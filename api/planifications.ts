import { MongoClient, ServerApiVersion } from 'mongodb';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import * as XLSX from 'xlsx';

// Accepte MONGO_URL ou MONGODB_URI (les deux noms sont courants)
const MONGO_URL = (process.env.MONGO_URL || process.env.MONGODB_URI || '').trim();
const DB_NAME = 'planpei';
const COLLECTION_NAME = 'planifications';
const INTER_COLLECTION_NAME = 'interdisciplinary_units';
const SEA_COLLECTION_NAME = 'sea_plans';

// In-memory store fallbacks uniquement si MONGO_URL n'est pas configurée
const inMemoryStore = new Map<string, { key: string; subject: string; grade: string; plans: any[]; lastUpdated: string }>();
const inMemoryInterStore = new Map<string, any>();
const inMemorySeaStore = new Map<string, any>();

const CONNECT_TIMEOUT_MS = 10_000;
const SOCKET_TIMEOUT_MS = 30_000;
const SERVER_SELECTION_TIMEOUT_MS = 10_000;
const MONGO_RETRY_COOLDOWN_MS = 10_000;

let cachedClient: MongoClient | null = null;
let connectingPromise: Promise<MongoClient | null> | null = null;
let mongoRetryAfter = 0;

function stripMongoId<T extends Record<string, any>>(doc: T): Omit<T, '_id'> {
  if (!doc || typeof doc !== 'object') return doc;
  const { _id, ...rest } = doc;
  return rest;
}

async function connectToDatabase(): Promise<MongoClient | null> {
  if (!MONGO_URL) return null;
  if (!MONGO_URL.startsWith('mongodb://') && !MONGO_URL.startsWith('mongodb+srv://')) {
    return null;
  }

  if (cachedClient) {
    return cachedClient;
  }

  if (Date.now() < mongoRetryAfter) {
    return null;
  }

  if (connectingPromise) {
    return connectingPromise;
  }

  connectingPromise = (async () => {
    try {
      const client = new MongoClient(MONGO_URL, {
        serverApi: {
          version: ServerApiVersion.v1,
          strict: false,
          deprecationErrors: false,
        },
        maxPoolSize: 30,
        minPoolSize: 1,
        maxIdleTimeMS: 60_000,
        connectTimeoutMS: CONNECT_TIMEOUT_MS,
        socketTimeoutMS: SOCKET_TIMEOUT_MS,
        serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
        retryWrites: true,
        retryReads: true,
      });

      await client.connect();
      client.on('topologyClosed', () => {
        if (cachedClient === client) {
          cachedClient = null;
        }
      });
      cachedClient = client;
      mongoRetryAfter = 0;
      console.log('[MongoDB/planifications] Connexion établie avec succès');
      return client;
    } catch (err: any) {
      console.warn('[MongoDB/planifications] Connexion temporairement impossible (nouvelle tentative dans 10s):', err?.message || err);
      mongoRetryAfter = Date.now() + MONGO_RETRY_COOLDOWN_MS;
      return null;
    } finally {
      connectingPromise = null;
    }
  })();

  return connectingPromise;
}

async function withMongoRetry<T>(operation: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || '');
      const isTransient =
        err?.hasErrorLabel?.('TransientTransactionError') ||
        err?.hasErrorLabel?.('RetryableWriteError') ||
        /ECONNRESET|ETIMEDOUT|socket|topology|pool|closed|WriteConflict|temporarily/i.test(msg);

      if (/topology.*closed|client.*closed/i.test(msg)) {
        cachedClient = null;
      }

      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }

      const backoff = 120 * attempt + Math.floor(Math.random() * 120);
      await new Promise(resolve => setTimeout(resolve, backoff));
    }
  }
  throw lastError;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // CORS headers pour permettre les requêtes depuis le frontend
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, X-User-Role, X-Username, X-Import-Mode'
  );

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  const dataType = String(req.query.type || '').trim().toLowerCase();
  const isInterType = dataType === 'interdisciplinary';
  const isSeaType = dataType === 'sea';
  const mongoConfigured = Boolean(
    MONGO_URL && (MONGO_URL.startsWith('mongodb://') || MONGO_URL.startsWith('mongodb+srv://'))
  );

  try {
    const client = await connectToDatabase();

    // CRITIQUE : Si MongoDB est configuré mais momentanément injoignable lors d'une écriture,
    // renvoyer 503 afin que le client réessaie au lieu de perdre les données en RAM volatile !
    if (!client && mongoConfigured && (req.method === 'POST' || req.method === 'DELETE')) {
      return res.status(503).json({
        success: false,
        retryable: true,
        error: 'Base de données temporairement indisponible — nouvelle tentative automatique requise.',
      });
    }

    // ═════════════════════════════════════════════════════════════════════════
    // MODE LOCAL (IN-MEMORY) UNIQUEMENT SI MONGO_URL NON CONFIGURÉE
    // ═════════════════════════════════════════════════════════════════════════
    if (!client) {
      res.setHeader('X-Storage-Mode', 'in-memory');

      // ── Interdisciplinaire & SEA en mode local ──
      if (isInterType || isSeaType) {
        const store = isInterType ? inMemoryInterStore : inMemorySeaStore;

        if (req.method === 'GET') {
          const gradeFilter = req.query.grade ? String(req.query.grade).trim() : '';
          let items = Array.from(store.values());
          if (gradeFilter) {
            items = items.filter(it => String(it?.grade || '').trim() === gradeFilter);
          }
          return res.status(200).json({ items, lastUpdated: new Date().toISOString(), mode: 'local' });
        }

        if (req.method === 'POST') {
          const body = req.body || {};
          const incoming: any[] = Array.isArray(body.items) ? body.items : (body.item ? [body.item] : []);
          const now = new Date().toISOString();
          let savedCount = 0;

          for (const rawItem of incoming) {
            if (!rawItem || typeof rawItem !== 'object') continue;
            const clean = stripMongoId(rawItem);
            const itemId = String(clean.id || '').trim() || `${isInterType ? 'inter' : 'sea'}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
            store.set(itemId, { ...clean, id: itemId, updatedAt: now });
            savedCount++;
          }

          return res.status(200).json({
            success: true,
            saved: savedCount,
            total: store.size,
            lastUpdated: now,
            mode: 'local',
          });
        }

        if (req.method === 'DELETE') {
          const idParam = req.query.id ? String(req.query.id).trim() : '';
          const gradeParam = req.query.grade ? String(req.query.grade).trim() : '';
          let deleted = 0;
          if (idParam) {
            if (store.delete(idParam)) deleted = 1;
          } else if (gradeParam) {
            for (const [k, v] of store.entries()) {
              if (String(v?.grade || '').trim() === gradeParam) {
                store.delete(k);
                deleted++;
              }
            }
          }
          return res.status(200).json({ success: true, deleted, mode: 'local' });
        }

        return res.status(405).json({ error: 'Méthode non autorisée' });
      }

      if (req.method === 'GET') {
        const { subject, grade, export: exportType } = req.query;

        if (exportType === 'excel' || exportType === 'xlsx') {
          const wb = XLSX.utils.book_new();
          const rows: any[] = [];
          for (const item of inMemoryStore.values()) {
            for (const p of item.plans || []) {
              rows.push({
                'ID_Unité': p.id || '',
                'Titre': p.title || '',
                'Matière': p.subject || item.subject,
                'Niveau_Classe': p.gradeLevel || item.grade,
                'Enseignant': p.teacherName || '',
                'Durée': p.duration || '',
                'Année_Scolaire': p.schoolYear || '2026/2027',
                'Concept_Clé': p.keyConcept || '',
                'Contexte_Mondial': p.globalContext || '',
                'Énoncé_de_Recherche': p.statementOfInquiry || '',
                'Dernière_Mise_à_Jour': item.lastUpdated || '',
                '_full_data_json': JSON.stringify(p),
              });
            }
          }
          const ws = XLSX.utils.json_to_sheet(rows);
          XLSX.utils.book_append_sheet(wb, ws, 'Unités PEI');
          const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' });
          res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
          res.setHeader('Content-Disposition', `attachment; filename="export_PEI_${new Date().toISOString().slice(0,10)}.xlsx"`);
          return res.status(200).send(buffer);
        }

        if (!subject && grade) {
          const list = Array.from(inMemoryStore.values()).filter(item => item.grade === String(grade));
          return res.status(200).json(list);
        }

        if (subject && grade) {
          const key = `${String(subject)}_${String(grade)}`;
          const existing = inMemoryStore.get(key);
          if (existing) {
            return res.status(200).json(existing);
          }
          return res.status(200).json({ key, plans: [], lastUpdated: null });
        }

        return res.status(200).json(Array.from(inMemoryStore.values()));
      }

      if (req.method === 'POST') {
        const { subject, grade, plans } = req.body;
        if (!subject || !grade || !Array.isArray(plans)) {
          return res.status(400).json({ error: 'Les champs subject, grade et plans sont requis' });
        }
        const key = `${String(subject)}_${String(grade)}`;
        const now = new Date().toISOString();
        inMemoryStore.set(key, { key, subject: String(subject), grade: String(grade), plans, lastUpdated: now });
        return res.status(200).json({ success: true, key, modified: 1, upserted: 1, lastUpdated: now, mode: 'local' });
      }

      if (req.method === 'DELETE') {
        const { subject, grade } = req.query;
        if (subject && grade) {
          inMemoryStore.delete(`${String(subject)}_${String(grade)}`);
        }
        return res.status(200).json({ success: true, deleted: 1 });
      }

      return res.status(200).json({ success: true });
    }

    // ═════════════════════════════════════════════════════════════════════════
    // MODE MONGODB ATLAS
    // ═════════════════════════════════════════════════════════════════════════
    const db = client.db(DB_NAME);

    // ── Collections dédiées : Thèmes Interdisciplinaires & Service en tant qu'Action (SEA) ──
    if (isInterType || isSeaType) {
      const targetCol = db.collection(isInterType ? INTER_COLLECTION_NAME : SEA_COLLECTION_NAME);

      if (req.method === 'GET') {
        const gradeFilter = req.query.grade ? String(req.query.grade).trim() : '';
        const filter: Record<string, any> = gradeFilter ? { grade: gradeFilter } : {};
        const docs = await withMongoRetry(() =>
          targetCol.find(filter).sort({ updatedAt: -1, createdAt: -1 }).toArray()
        );
        const items = docs.map(d => stripMongoId(d));
        return res.status(200).json({
          items,
          lastUpdated: items[0]?.updatedAt || items[0]?.createdAt || new Date().toISOString(),
        });
      }

      if (req.method === 'POST') {
        const body = req.body || {};
        const incoming: any[] = Array.isArray(body.items) ? body.items : (body.item ? [body.item] : []);
        const now = new Date().toISOString();

        if (incoming.length === 0) {
          return res.status(200).json({ success: true, saved: 0, lastUpdated: now });
        }

        const ops = incoming
          .filter(it => it && typeof it === 'object')
          .map((rawItem, idx) => {
            const clean = stripMongoId(rawItem);
            const itemId =
              String(clean.id || '').trim() ||
              `${isInterType ? 'inter' : 'sea'}_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 8)}`;
            const docToSave = {
              ...clean,
              id: itemId,
              grade: String(clean.grade || '').trim(),
              createdAt: clean.createdAt || now,
              updatedAt: now,
            };
            return {
              updateOne: {
                filter: { id: itemId },
                update: { $set: docToSave },
                upsert: true,
              },
            };
          });

        if (ops.length > 0) {
          await withMongoRetry(() => targetCol.bulkWrite(ops, { ordered: false }));
        }

        return res.status(200).json({
          success: true,
          persisted: true,
          saved: ops.length,
          lastUpdated: now,
        });
      }

      if (req.method === 'DELETE') {
        const idParam = req.query.id ? String(req.query.id).trim() : '';
        const gradeParam = req.query.grade ? String(req.query.grade).trim() : '';
        if (idParam) {
          const result = await withMongoRetry(() => targetCol.deleteOne({ id: idParam }));
          return res.status(200).json({ success: true, deleted: result.deletedCount });
        }
        if (gradeParam) {
          const result = await withMongoRetry(() => targetCol.deleteMany({ grade: gradeParam }));
          return res.status(200).json({ success: true, deleted: result.deletedCount });
        }
        return res.status(400).json({ error: 'Le paramètre id ou grade est requis' });
      }

      return res.status(405).json({ error: 'Méthode non autorisée' });
    }

    const collection = db.collection(COLLECTION_NAME);

    // GET: Récupérer les planifications pour une matière/classe
    if (req.method === 'GET') {
      const { subject, grade, export: exportType } = req.query;

      // ── Export Excel: toutes les données complètes ──────────────────────
      if (exportType === 'excel' || exportType === 'xlsx') {
        const allPlanifications = await collection.find({}).toArray();
        const wb = XLSX.utils.book_new();
        const rows: any[] = [];

        const sanitizeCell = (val: any): any => {
          if (val === null || val === undefined) return '';
          if (typeof val === 'string') return val.length > 32000 ? val.slice(0, 32000) : val;
          if (typeof val === 'number' || typeof val === 'boolean') return val;
          const s = JSON.stringify(val);
          return s.length > 32000 ? s.slice(0, 32000) : s;
        };

        for (const planif of allPlanifications) {
          const plans = planif.plans || [];
          for (const p of plans) {
            const rawJson = JSON.stringify(p);
            const row: Record<string, any> = {
              'ID_Unité': sanitizeCell(p.id || ''),
              'Titre': sanitizeCell(p.title || ''),
              'Matière': sanitizeCell(p.subject || ''),
              'Niveau_Classe': sanitizeCell(p.gradeLevel || ''),
              'Enseignant': sanitizeCell(p.teacherName || ''),
              'Durée': sanitizeCell(p.duration || ''),
              'Année_Scolaire': sanitizeCell(p.schoolYear || '2026/2027'),
              'Nb_Heures': sanitizeCell(p.numberOfHours || ''),
              'Nb_Périodes': sanitizeCell(p.numberOfPeriods || ''),
              'Date_Début': sanitizeCell(p.startDate || ''),
              'Date_Fin': sanitizeCell(p.endDate || ''),
              'Concept_Clé': sanitizeCell(p.keyConcept || ''),
              'Concepts_Connexes': sanitizeCell((p.relatedConcepts || []).join('; ')),
              'Contexte_Mondial': sanitizeCell(p.globalContext || ''),
              'Énoncé_de_Recherche': sanitizeCell(p.statementOfInquiry || ''),
              'Questions_Factuelles': sanitizeCell((p.inquiryQuestions?.factual || []).join(' | ')),
              'Questions_Conceptuelles': sanitizeCell((p.inquiryQuestions?.conceptual || []).join(' | ')),
              'Questions_Débat': sanitizeCell((p.inquiryQuestions?.debatable || []).join(' | ')),
              'Objectifs_IB': sanitizeCell((p.objectives || []).join('; ')),
              'Compétences_ATL': sanitizeCell((Array.isArray(p.atlSkills) ? p.atlSkills : [p.atlSkills || '']).join('; ')),
              'Contenu_Notions': sanitizeCell((p.content || '').replace(/\n/g, ' ')),
              'Processus_Apprentissage': sanitizeCell((p.learningExperiences || '').replace(/\n/g, ' ')),
              'Évaluation_Formative': sanitizeCell((p.formativeAssessment || '').replace(/\n/g, ' ')),
              'Évaluation_Sommative': sanitizeCell((p.summativeAssessment || '').replace(/\n/g, ' ')),
              'Différenciation': sanitizeCell((p.differentiation || '').replace(/\n/g, ' ')),
              'Ressources': sanitizeCell((p.resources || '').replace(/\n/g, ' ')),
              'Réflexion_Avant': sanitizeCell((p.reflection?.prior || '').replace(/\n/g, ' ')),
              'Réflexion_Pendant': sanitizeCell((p.reflection?.during || '').replace(/\n/g, ' ')),
              'Réflexion_Après': sanitizeCell((p.reflection?.after || '').replace(/\n/g, ' ')),
              'Critères_Évaluation': sanitizeCell((p.assessments || []).map((a: any) => `Critère ${a.criterion}: ${a.criterionName}`).join('; ')),
              'Nb_Séances': sanitizeCell(String((p.sessions || []).length)),
              'Dernière_Mise_à_Jour': sanitizeCell(p.lastDetailUpdate || planif.lastUpdated || ''),
              '_full_data_json': rawJson.length > 30000 ? rawJson.slice(0, 30000) : rawJson,
            };
            if (rawJson.length > 30000) {
              row['_full_data_json_p2'] = rawJson.slice(30000, 60000);
            }
            if (rawJson.length > 60000) {
              row['_full_data_json_p3'] = rawJson.slice(60000, 90000);
            }
            rows.push(row);
          }
        }

        const ws = XLSX.utils.json_to_sheet(rows);
        XLSX.utils.book_append_sheet(wb, ws, 'Unités PEI');

        // Inclure également les unités interdisciplinaires et projets SEA stockés dans MongoDB
        try {
          const allInterDocs = await withMongoRetry(() =>
            db.collection(INTER_COLLECTION_NAME).find({}).toArray()
          );
          if (allInterDocs.length > 0) {
            const interRows = allInterDocs.map(doc => {
              const u = stripMongoId(doc);
              const rawJson = JSON.stringify(u);
              return {
                'ID': sanitizeCell(u.id || ''),
                'Titre': sanitizeCell(u.title || ''),
                'Classe': sanitizeCell(u.grade || ''),
                'Disciplines': sanitizeCell(Array.isArray(u.disciplines) ? u.disciplines.join(' + ') : ''),
                'Concept_Clé': sanitizeCell(u.keyConcept || ''),
                'Contexte_Mondial': sanitizeCell(u.globalContext || ''),
                'Énoncé_de_Recherche': sanitizeCell(u.statementOfInquiry || ''),
                'Date_Création': sanitizeCell(u.createdAt || ''),
                '_full_data_json': rawJson.length > 30000 ? rawJson.slice(0, 30000) : rawJson,
              };
            });
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(interRows), 'Interdisciplinaire');
          }
        } catch {}

        try {
          const allSeaDocs = await withMongoRetry(() =>
            db.collection(SEA_COLLECTION_NAME).find({}).toArray()
          );
          if (allSeaDocs.length > 0) {
            const seaRows = allSeaDocs.map(doc => {
              const s = stripMongoId(doc);
              const rawJson = JSON.stringify(s);
              return {
                'ID': sanitizeCell(s.id || ''),
                'Titre_Projet': sanitizeCell(s.title || ''),
                'Classe': sanitizeCell(s.grade || ''),
                'Matière_Source': sanitizeCell(s.subject || ''),
                'Unité_Source': sanitizeCell(s.sourceUnitTitle || ''),
                'Description': sanitizeCell(s.projectDescription || ''),
                'Besoin_Communautaire': sanitizeCell(s.communityNeed || ''),
                'Date_Création': sanitizeCell(s.createdAt || ''),
                '_full_data_json': rawJson.length > 30000 ? rawJson.slice(0, 30000) : rawJson,
              };
            });
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(seaRows), 'Service_et_Action');
          }
        } catch {}

        const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' });

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="export_toutes_donnees_PEI_${new Date().toISOString().slice(0,10)}.xlsx"`);
        return res.status(200).send(buffer);
      }

      // Si seulement grade est fourni, retourner toutes les matières pour cette classe
      if (!subject && grade) {
        const cleanGrade = String(grade).trim();
        const planifications = await withMongoRetry(() => collection.find({ grade: cleanGrade }).toArray());
        return res.status(200).json(planifications);
      }

      if (!subject || !grade) {
        return res.status(400).json({ 
          error: 'Les paramètres subject et grade sont requis (ou seulement grade pour toutes les matières)' 
        });
      }

      const cleanSubject = String(subject).trim();
      const cleanGrade = String(grade).trim();
      const key = `${cleanSubject}_${cleanGrade}`;
      const planification = await withMongoRetry(() => collection.findOne({ key }));

      if (planification) {
        return res.status(200).json({ 
          key: planification.key,
          plans: planification.plans,
          lastUpdated: planification.lastUpdated
        });
      } else {
        return res.status(200).json({ 
          key,
          plans: [],
          lastUpdated: null
        });
      }
    }

    // POST: Sauvegarder/Mettre à jour les planifications
    if (req.method === 'POST') {
      const { subject, grade, plans } = req.body || {};

      if (!subject || !grade || !Array.isArray(plans)) {
        return res.status(400).json({ 
          error: 'Les champs subject, grade et plans (array) sont requis' 
        });
      }

      const cleanSubject = String(subject).trim();
      const cleanGrade = String(grade).trim();
      const key = `${cleanSubject}_${cleanGrade}`;
      const now = new Date().toISOString();

      const result = await withMongoRetry(() =>
        collection.updateOne(
          { key },
          {
            $set: {
              key,
              subject: cleanSubject,
              grade: cleanGrade,
              plans,
              lastUpdated: now
            }
          },
          { upsert: true }
        )
      );

      return res.status(200).json({
        success: true,
        key,
        modified: result.modifiedCount,
        upserted: result.upsertedCount,
        lastUpdated: now
      });
    }

    // DELETE: Supprimer une planification ou toutes les planifications
    if (req.method === 'DELETE') {
      const { subject, grade, all } = req.query;

      if (all === 'true') {
        const result = await withMongoRetry(() => collection.deleteMany({}));
        return res.status(200).json({
          success: true,
          deleted: result.deletedCount,
          message: 'Toutes les planifications ont été réinitialisées'
        });
      }

      if (!subject || !grade) {
        return res.status(400).json({ 
          error: 'Les paramètres subject et grade sont requis (ou all=true)' 
        });
      }

      const key = `${String(subject).trim()}_${String(grade).trim()}`;
      const result = await withMongoRetry(() => collection.deleteOne({ key }));

      return res.status(200).json({
        success: true,
        deleted: result.deletedCount
      });
    }

    // Méthode non supportée
    return res.status(405).json({ error: 'Méthode non autorisée' });

  } catch (error: any) {
    console.error('Erreur API MongoDB:', error);

    // Fournir des messages d'erreur lisibles selon le type d'erreur
    let userMessage = error.message || 'Erreur serveur inconnue';

    if (
      error.code === 'ENOTFOUND' ||
      (error.message && error.message.includes('ENOTFOUND'))
    ) {
      userMessage =
        'Impossible de résoudre le nom d\'hôte MongoDB. ' +
        'Vérifiez que MONGO_URL est correctement configurée dans les variables d\'environnement Vercel ' +
        'et que l\'IP de Vercel est autorisée dans MongoDB Atlas (Network Access > Allow from anywhere : 0.0.0.0/0).';
      // Invalider le cache pour forcer une nouvelle tentative de connexion
      if (cachedClient) {
        try { await cachedClient.close(); } catch (_) {}
        cachedClient = null;
      }
    } else if (
      error.message &&
      (error.message.includes('authentication failed') || error.message.includes('AuthenticationFailed'))
    ) {
      userMessage =
        'Échec d\'authentification MongoDB. ' +
        'Vérifiez le nom d\'utilisateur et le mot de passe dans votre chaîne MONGO_URL.';
      if (cachedClient) {
        try { await cachedClient.close(); } catch (_) {}
        cachedClient = null;
      }
    } else if (
      error.message &&
      (error.message.includes('MONGO_URL') || error.message.includes('MONGODB_URI'))
    ) {
      userMessage = error.message; // Message d'erreur de configuration déjà lisible
    }

    return res.status(500).json({
      error: 'Erreur serveur MongoDB',
      message: userMessage,
    });
  }
}
