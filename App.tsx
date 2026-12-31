import React, { useState, useEffect } from 'react';
import { UnitPlan, AppView, AppMode } from './types';
import Dashboard from './components/Dashboard';
import UnitPlanForm from './components/UnitPlanForm';
import AuthenticationScreen from './components/AuthenticationScreen';
import HomeScreen from './components/HomeScreen';
import ExamsWizard from './components/ExamsWizard';
import ErrorBoundary from './components/ErrorBoundary';
import StudentEvaluationPortal from './components/StudentEvaluationPortal';
import TeacherEvaluationsManager from './components/TeacherEvaluationsManager';
import StudentBookletsManager from './components/StudentBookletsManager';
import ArabicBookletTeacherPortal from './components/ArabicBookletTeacherPortal';
import EnglishBookletTeacherPortal from './components/EnglishBookletTeacherPortal';
import { sanitizeUnitPlan } from './services/geminiService';
import { loadPlansFromDatabase, savePlansToDatabase, migrateLocalStorageToMongoDB, needsMigration, cleanupInvalidLocalStorageKeys } from './services/databaseService';
import { mergePlansWithReplacement, deduplicatePlans } from './services/excelBackupService';
import { loadCriteria } from './services/ibCriteriaService';
import {
  getCurrentUser,
  setCurrentUser,
  recordTeacherUnitChange,
  isBlockedLegacyUsername,
  isBlockedLegacyUser,
  verifyActiveSession,
  type AppUser,
} from './services/authService';
import { flushPendingInterAndSEASync } from './services/interdisciplinarySeaService';
import { flushPendingSubmissions } from './services/onlineEvaluationService';

// ─── Initialisation synchrone depuis localStorage ───────────────────────────
function getInitialAuthState(): boolean {
  try {
    const raw = localStorage.getItem('currentUser') || '';
    const username = localStorage.getItem('userUsername') || '';
    const role = localStorage.getItem('userRole') || '';
    let parsed: Partial<AppUser> | null = null;
    try {
      parsed = raw ? (JSON.parse(raw) as Partial<AppUser>) : null;
    } catch {
      parsed = null;
    }

    if (
      isBlockedLegacyUsername(username) ||
      (parsed && isBlockedLegacyUser(parsed)) ||
      (role && role !== 'admin' && role !== 'teacher')
    ) {
      setCurrentUser(null);
      return false;
    }
    return localStorage.getItem('isAuthenticated') === 'true' && Boolean(parsed);
  } catch {
    return false;
  }
}

function getInitialSession(): { subject: string; grade: string; mode?: AppMode } | null {
  try {
    const raw = localStorage.getItem('userSession');
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function isArabicBookletDirectUrl(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const urlParams = new URLSearchParams(window.location.search);
    const pathname = (window.location.pathname || '').replace(/\/+$/, '').toLowerCase();
    return (
      urlParams.get('mode') === 'arabic-booklet' ||
      urlParams.get('arabicBooklet') === '1' ||
      pathname === '/arabic-booklet'
    );
  } catch {
    return false;
  }
}

function isEnglishBookletDirectUrl(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const urlParams = new URLSearchParams(window.location.search);
    const pathname = (window.location.pathname || '').replace(/\/+$/, '').toLowerCase();
    return (
      urlParams.get('mode') === 'english-booklet' ||
      urlParams.get('englishBooklet') === '1' ||
      pathname === '/english-booklet'
    );
  } catch {
    return false;
  }
}

function getInitialView(
  authenticated: boolean,
  session: { subject: string; grade: string; mode?: AppMode } | null
): AppView {
  try {
    if (typeof window !== 'undefined') {
      if (isArabicBookletDirectUrl()) {
        return AppView.ARABIC_BOOKLET_PORTAL;
      }
      if (isEnglishBookletDirectUrl()) {
        return AppView.ENGLISH_BOOKLET_PORTAL;
      }
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('mode') === 'student' || urlParams.get('code') || urlParams.get('eval')) {
        return AppView.STUDENT_PORTAL;
      }
    }
  } catch {}
  if (!authenticated) return AppView.LOGIN;
  try {
    const savedView = localStorage.getItem('currentView') as AppView | null;
    if (savedView && savedView !== AppView.LOGIN && savedView !== AppView.EDITOR) {
      return savedView;
    }
    if (session?.mode === AppMode.EXAMS) return AppView.EXAMS_WIZARD;
    if (session?.mode === AppMode.PEI_PLANNER && session.subject && session.grade) {
      return AppView.DASHBOARD;
    }
    return AppView.HOME;
  } catch { return AppView.HOME; }
}

// ─────────────────────────────────────────────────────────────────────────────

const App: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => getInitialAuthState());
  const [authNotice, setAuthNotice] = useState<string>('');
  const [currentUser, setCurrentUserState] = useState<AppUser | null>(() =>
    getInitialAuthState() ? getCurrentUser() : null
  );
  const [session, setSession] = useState<{ subject: string; grade: string; mode?: AppMode } | null>(
    () => (getInitialAuthState() ? getInitialSession() : null)
  );
  const [initialStudentCode, setInitialStudentCode] = useState<string>(() => {
    try {
      if (typeof window !== 'undefined') {
        const p = new URLSearchParams(window.location.search);
        return p.get('code') || p.get('eval') || '';
      }
    } catch {}
    return '';
  });
  const [arabicPortalParams] = useState<{ grade: string; term: string; lockGrade: boolean }>(() => {
    try {
      if (typeof window !== 'undefined') {
        const p = new URLSearchParams(window.location.search);
        return {
          grade: p.get('grade') || 'PEI 1',
          term: p.get('term') || 'Semestre 1',
          lockGrade: p.get('lock') === '1',
        };
      }
    } catch {}
    return { grade: 'PEI 1', term: 'Semestre 1', lockGrade: false };
  });
  const [view, setView] = useState<AppView>(() => {
    const auth = getInitialAuthState();
    const sess = auth ? getInitialSession() : null;
    return getInitialView(auth, sess);
  });

  const [currentPlans, setCurrentPlans] = useState<UnitPlan[]>([]);
  const [editingPlan, setEditingPlan] = useState<UnitPlan | undefined>(undefined);
  const [migrationDone, setMigrationDone] = useState(false);
  const [bookletGrade, setBookletGrade] = useState<string>('PEI 4');
  const [reloadTrigger, setReloadTrigger] = useState<number>(0);

  // Vérification automatique de session : déconnecte immédiatement tout ancien compte Alkawthar ou compte supprimé/désactivé
  useEffect(() => {
    if (view === AppView.ARABIC_BOOKLET_PORTAL || view === AppView.ENGLISH_BOOKLET_PORTAL || view === AppView.STUDENT_PORTAL) {
      return;
    }

    const forceLogoutWithNotice = (msg: string) => {
      setCurrentUser(null);
      setIsAuthenticated(false);
      setCurrentUserState(null);
      setSession(null);
      setCurrentPlans([]);
      setView(AppView.LOGIN);
      setAuthNotice(msg);
    };

    const checkSession = async () => {
      if (!isAuthenticated) return;
      const activeUser = getCurrentUser();
      if (!activeUser || isBlockedLegacyUser(activeUser)) {
        forceLogoutWithNotice("L'ancien compte Alkawthar a été désactivé. Vous avez été déconnecté automatiquement. Veuillez vous reconnecter avec votre compte enseignant ou administrateur.");
        return;
      }
      const res = await verifyActiveSession(activeUser);
      if (!res.valid) {
        forceLogoutWithNotice(
          res.reason === 'legacy_account_disabled'
            ? "L'ancien compte Alkawthar a été désactivé. Vous avez été déconnecté automatiquement. Veuillez vous reconnecter avec votre compte enseignant ou administrateur."
            : "Votre session a été fermée car ce compte n'est plus actif. Veuillez vous reconnecter avec votre compte enseignant ou administrateur."
        );
      }
    };

    checkSession();
    window.addEventListener('focus', checkSession);
    window.addEventListener('storage', checkSession);
    return () => {
      window.removeEventListener('focus', checkSession);
      window.removeEventListener('storage', checkSession);
    };
  }, [isAuthenticated, view]);

  // Ref pour suivre la session actuellement chargée et empêcher toute contamination inter-classes
  const loadedSessionKeyRef = React.useRef<string | null>(null);
  const loadSeqRef = React.useRef<number>(0);

  useEffect(() => {
    const handlePlansUpdated = () => setReloadTrigger(prev => prev + 1);
    window.addEventListener('planifications_updated', handlePlansUpdated);
    return () => window.removeEventListener('planifications_updated', handlePlansUpdated);
  }, []);

  // Migration automatique au démarrage (ignorée sur les liens directs Arabe / Anglais)
  useEffect(() => {
    if (view === AppView.ARABIC_BOOKLET_PORTAL || view === AppView.ENGLISH_BOOKLET_PORTAL) return;
    const runMigration = async () => {
      if (migrationDone) return;
      try {
        cleanupInvalidLocalStorageKeys();
        if (needsMigration()) {
          const result = await migrateLocalStorageToMongoDB();
          console.log(`✅ Migration: ${result.migrated} planification(s) migrée(s)`);
        }
        // Synchroniser automatiquement les travaux d'élèves et thèmes interdisciplinaires/SEA en attente vers MongoDB
        flushPendingSubmissions().catch(() => {});
        flushPendingInterAndSEASync().catch(() => {});
        setMigrationDone(true);
      } catch (error) {
        console.error('❌ Erreur migration:', error);
        setMigrationDone(true);
      }
    };
    runMigration();

    const handleOnlineSync = () => {
      flushPendingSubmissions().catch(() => {});
      flushPendingInterAndSEASync().catch(() => {});
    };
    window.addEventListener('online', handleOnlineSync);
    return () => window.removeEventListener('online', handleOnlineSync);
  }, []);

  // Charger les plans et les critères IB quand la session change (et vider immédiatement pour éviter toute fuite vers une autre classe)
  useEffect(() => {
    if (view === AppView.ARABIC_BOOKLET_PORTAL || view === AppView.ENGLISH_BOOKLET_PORTAL) return;
    if (session && session.subject && session.grade) {
      const targetKey = `${session.subject.trim()}_${session.grade.trim()}`;
      const currentSeq = ++loadSeqRef.current;
      if (loadedSessionKeyRef.current !== targetKey) {
        loadedSessionKeyRef.current = null;
        setCurrentPlans([]); // Nettoie immédiatement les plans de l'ancienne classe
      }

      const loadPlans = async () => {
        try {
          // 1. Précharger les objectifs spécifiques IB mis à jour par les enseignants depuis MongoDB / localStorage
          await loadCriteria(session.subject, session.grade).catch(() => {});

          // 2. Charger les unités de cette classe et matière strictement
          const plans = await loadPlansFromDatabase(session.subject, session.grade);

          // Si une nouvelle planification a été lancée ou la session a changé pendant le chargement, ignorer ce résultat obsolète
          if (loadSeqRef.current !== currentSeq) {
            return;
          }

          // Filtrage STRICT : ne garder que les unités appartenant explicitement à cette classe et matière
          const strictlyFiltered = plans.filter(p => {
            const matchesSubject = !p.subject || p.subject.trim().toLowerCase() === session.subject.trim().toLowerCase();
            const matchesGrade = !p.gradeLevel || p.gradeLevel.trim().toLowerCase() === session.grade.trim().toLowerCase();
            return matchesSubject && matchesGrade;
          });
          const sanitizedPlans = deduplicatePlans(
            strictlyFiltered.map((p, idx) =>
              sanitizeUnitPlan(
                {
                  ...p,
                  id: p.id ? String(p.id) : `unit_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 8)}`,
                },
                session.subject,
                session.grade
              )
            )
          );

          // Vérifier que la session n'a pas basculé entre temps
          if (loadSeqRef.current === currentSeq && session && `${session.subject.trim()}_${session.grade.trim()}` === targetKey) {
            loadedSessionKeyRef.current = targetKey;
            setCurrentPlans(sanitizedPlans);
          }
        } catch (error) {
          console.error('❌ Erreur chargement plans:', error);
        }
      };
      loadPlans();
    } else {
      loadSeqRef.current++;
      loadedSessionKeyRef.current = null;
      setCurrentPlans([]);
    }
  }, [session?.subject, session?.grade, reloadTrigger]);

  // Sauvegarder automatiquement quand les plans changent APRÈS chargement complet
  useEffect(() => {
    if (session && session.subject && session.grade && currentPlans.length > 0) {
      const currentKey = `${session.subject.trim()}_${session.grade.trim()}`;
      // Vérifier que les plans actuels correspondent bien à la session courante chargée
      if (loadedSessionKeyRef.current === currentKey) {
        // Valider l'intégrité de classe de chaque unité
        const allMatchGrade = currentPlans.every(p =>
          (!p.gradeLevel || p.gradeLevel.trim().toLowerCase() === session.grade.trim().toLowerCase()) &&
          (!p.subject || p.subject.trim().toLowerCase() === session.subject.trim().toLowerCase())
        );

        if (allMatchGrade) {
          const savePlans = async () => {
            try {
              await savePlansToDatabase(session.subject, session.grade, currentPlans);
            } catch (error) {
              console.error('❌ Erreur sauvegarde plans:', error);
            }
          };
          savePlans();
        } else {
          console.warn('⚠️ Sauvegarde automatique ignorée pour préserver la séparation stricte des classes.');
        }
      }
    }
  }, [currentPlans]);

  // ── Handlers ───────────────────────────────────────────────────────────────

  const handleAuthenticated = () => {
    setAuthNotice('');
    setIsAuthenticated(true);
    const user = getCurrentUser();
    setCurrentUserState(user);
    const savedSession = getInitialSession();
    const savedView = localStorage.getItem('currentView') as AppView | null;

    if (savedSession && savedSession.mode === AppMode.EXAMS) {
      setSession(savedSession);
      setView(AppView.EXAMS_WIZARD);
    } else if (
      savedSession && savedSession.mode === AppMode.PEI_PLANNER &&
      savedSession.subject && savedSession.grade && savedView === AppView.DASHBOARD
    ) {
      // Check if teacher can access this subject
      if (user?.role === 'admin' || user?.subjects?.includes(savedSession.subject)) {
        setSession(savedSession);
        setView(AppView.DASHBOARD);
      } else {
        setView(AppView.HOME);
        localStorage.setItem('currentView', AppView.HOME);
      }
    } else {
      setView(AppView.HOME);
      localStorage.setItem('currentView', AppView.HOME);
    }
  };

  const handleSelectSubjectGrade = (subject: string, grade: string, mode: AppMode) => {
    // Check permission for teachers
    if (currentUser?.role === 'teacher' && !currentUser.subjects.includes(subject)) {
      alert(`Accès refusé : vous n'êtes pas autorisé à accéder à la matière "${subject}".`);
      return;
    }
    if (mode === AppMode.EXAMS) {
      const sessionData = { subject: '', grade: '', mode };
      setSession(sessionData);
      setView(AppView.EXAMS_WIZARD);
      localStorage.setItem('userSession', JSON.stringify(sessionData));
      localStorage.setItem('currentView', AppView.EXAMS_WIZARD);
    } else {
      const sessionData = { subject, grade, mode };
      setSession(sessionData);
      setView(AppView.DASHBOARD);
      localStorage.setItem('userSession', JSON.stringify(sessionData));
      localStorage.setItem('currentView', AppView.DASHBOARD);
    }
  };

  const handleBackToHome = () => {
    setSession(null);
    setCurrentPlans([]);
    setView(AppView.HOME);
    localStorage.removeItem('userSession');
    localStorage.setItem('currentView', AppView.HOME);
  };

  const handleLogout = () => {
    setCurrentUser(null);
    localStorage.removeItem('isAuthenticated');
    localStorage.removeItem('authTimestamp');
    localStorage.removeItem('userRole');
    localStorage.removeItem('userName');
    localStorage.removeItem('userUsername');
    localStorage.removeItem('currentUser');
    localStorage.removeItem('userSession');
    localStorage.removeItem('currentView');
    setIsAuthenticated(false);
    setCurrentUserState(null);
    setSession(null);
    setCurrentPlans([]);
    setView(AppView.LOGIN);
  };

  const handleGoToExams = () => {
    const sessionData = { subject: '', grade: '', mode: AppMode.EXAMS };
    setSession(sessionData);
    setView(AppView.EXAMS_WIZARD);
    localStorage.setItem('userSession', JSON.stringify(sessionData));
    localStorage.setItem('currentView', AppView.EXAMS_WIZARD);
  };

  const handleCreateNew = () => {
    setEditingPlan({
      ...sanitizeUnitPlan({}, session?.subject || '', session?.grade || ''),
      teacherName: currentUser?.displayName || '',
      subject: session?.subject || '',
      gradeLevel: session?.grade || '',
    });
    setView(AppView.EDITOR);
    localStorage.setItem('currentView', AppView.EDITOR);
  };

  const handleEdit = (plan: UnitPlan) => {
    const cleanPlan = sanitizeUnitPlan(
      plan,
      plan.subject || session?.subject || '',
      plan.gradeLevel || session?.grade || ''
    );
    setEditingPlan(cleanPlan);
    setView(AppView.EDITOR);
    localStorage.setItem('currentView', AppView.EDITOR);
  };

  const handleDelete = (id: string) => {
    if (window.confirm('Êtes-vous sûr de vouloir supprimer ce plan ?')) {
      const planToDelete = currentPlans.find(p => p.id === id);
      const targetSubject = session?.subject || planToDelete?.subject || '';
      const targetGrade = session?.grade || planToDelete?.gradeLevel || '';

      setCurrentPlans(prev => {
        const updated = prev.filter(p => p.id !== id);
        if (session && session.subject && session.grade) {
          loadedSessionKeyRef.current = `${session.subject.trim()}_${session.grade.trim()}`;
          savePlansToDatabase(session.subject, session.grade, updated).catch(err =>
            console.error('❌ Erreur sauvegarde après suppression:', err)
          );
        }
        return updated;
      });

      if (planToDelete && targetSubject && targetGrade) {
        recordTeacherUnitChange({
          user: currentUser,
          subject: targetSubject,
          grade: targetGrade,
          requestType: 'deletion',
          unitId: planToDelete.id,
          unitTitle: planToDelete.title || 'Sans titre',
          previousPlan: planToDelete,
          newPlan: null,
        });
      }
    }
  };

  const handleSavePlan = (plan: UnitPlan) => {
    const targetSubject = session?.subject || plan.subject || '';
    const targetGrade = session?.grade || plan.gradeLevel || '';
    const previousPlan = currentPlans.find(p => p.id === plan.id) || null;
    const planToSave = sanitizeUnitPlan(
      {
        ...plan,
        subject: targetSubject,
        gradeLevel: targetGrade,
      },
      targetSubject,
      targetGrade
    );
    setCurrentPlans(prev => {
      const next = mergePlansWithReplacement(prev, [planToSave]);
      if (targetSubject && targetGrade) {
        loadedSessionKeyRef.current = `${targetSubject.trim()}_${targetGrade.trim()}`;
        savePlansToDatabase(targetSubject, targetGrade, next).catch(err =>
          console.error('❌ Erreur sauvegarde plan:', err)
        );
      }
      return next;
    });

    if (targetSubject && targetGrade) {
      recordTeacherUnitChange({
        user: currentUser,
        subject: targetSubject,
        grade: targetGrade,
        requestType: previousPlan ? 'modification' : 'creation',
        unitId: planToSave.id,
        unitTitle: planToSave.title || 'Sans titre',
        previousPlan,
        newPlan: planToSave,
      });
    }

    setView(AppView.DASHBOARD);
    localStorage.setItem('currentView', AppView.DASHBOARD);
  };

  const handleAddPlans = (newPlans: UnitPlan[]) => {
    if (!session) return;
    if (currentPlans.length > 0) {
      const confirmReplace = window.confirm(
        `⚠️ Une planification existe déjà pour ${session.subject} - ${session.grade}.\n\n` +
        `Voulez-vous REMPLACER l'ancienne planification par la nouvelle ?\n\n` +
        `- OUI: Remplacer complètement (efface les anciennes versions)\n- NON: Annuler`
      );
      if (!confirmReplace) return;
    }

    // Incrémenter le compteur de séquence pour empêcher tout ancien chargement asynchrone d'écraser ces nouvelles unités
    loadSeqRef.current++;
    const targetKey = `${session.subject.trim()}_${session.grade.trim()}`;
    loadedSessionKeyRef.current = targetKey;

    const batchTimestamp = Date.now();
    const signedPlans = newPlans.map((p, idx) =>
      sanitizeUnitPlan(
        {
          ...p,
          // Garantir un ID strictement unique pour chaque unité lancée afin qu'aucune unité ne soit supprimée par erreur
          id: `unit_${batchTimestamp}_${idx + 1}_${Math.random().toString(36).substring(2, 8)}`,
          subject: session.subject,
          gradeLevel: session.grade,
        },
        session.subject,
        session.grade
      )
    );

    const finalPlans = deduplicatePlans(signedPlans);
    setCurrentPlans(finalPlans);

    // Sauvegarder immédiatement en base de données et dans localStorage en effaçant toutes les anciennes versions de cette classe
    savePlansToDatabase(session.subject, session.grade, finalPlans).catch(err =>
      console.error('❌ Erreur sauvegarde immédiate de la nouvelle planification:', err)
    );

    alert(
      `✅ Planification enregistrée pour ${session.subject} - ${session.grade}\n\n` +
      `${finalPlans.length} unités créées et les anciennes versions ont été effacées.`
    );
  };

  const handleAddSingleUnit = (plan: UnitPlan) => {
    if (!session) return;
    loadSeqRef.current++;
    loadedSessionKeyRef.current = `${session.subject.trim()}_${session.grade.trim()}`;
    const signed = sanitizeUnitPlan(
      {
        ...plan,
        id: plan.id && !String(plan.id).match(/^\d+$/)
          ? String(plan.id)
          : `unit_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
        subject: session.subject,
        gradeLevel: session.grade,
      },
      session.subject,
      session.grade
    );
    setCurrentPlans(prev => {
      const next = mergePlansWithReplacement(prev, [signed]);
      savePlansToDatabase(session.subject, session.grade, next).catch(err =>
        console.error('❌ Erreur sauvegarde ajout unité:', err)
      );
      return next;
    });

    recordTeacherUnitChange({
      user: currentUser,
      subject: session.subject,
      grade: session.grade,
      requestType: 'creation',
      unitId: signed.id,
      unitTitle: signed.title || 'Sans titre',
      previousPlan: null,
      newPlan: signed,
    });
  };

  const handleUpdateUnit = (plan: UnitPlan) => {
    if (!session) return;
    loadSeqRef.current++;
    loadedSessionKeyRef.current = `${session.subject.trim()}_${session.grade.trim()}`;
    const previousPlan = currentPlans.find(p => p.id === plan.id) || null;
    const signed = sanitizeUnitPlan(
      { ...plan, subject: session.subject, gradeLevel: session.grade },
      session.subject,
      session.grade
    );
    setCurrentPlans(prev => {
      const next = mergePlansWithReplacement(prev, [signed]);
      savePlansToDatabase(session.subject, session.grade, next).catch(err =>
        console.error('❌ Erreur sauvegarde mise à jour unité:', err)
      );
      return next;
    });

    recordTeacherUnitChange({
      user: currentUser,
      subject: session.subject,
      grade: session.grade,
      requestType: 'modification',
      unitId: signed.id,
      unitTitle: signed.title || 'Sans titre',
      previousPlan,
      newPlan: signed,
    });
  };

  const handleCancel = () => {
    setView(AppView.DASHBOARD);
    localStorage.setItem('currentView', AppView.DASHBOARD);
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  // Espace Élève autonome (accessible avec code d'évaluation même sans compte prof)
  if (view === AppView.STUDENT_PORTAL) {
    return (
      <StudentEvaluationPortal
        initialAccessCode={initialStudentCode}
        onExit={() => {
          setView(isAuthenticated ? AppView.HOME : AppView.LOGIN);
          localStorage.setItem('currentView', isAuthenticated ? AppView.HOME : AppView.LOGIN);
        }}
      />
    );
  }

  // Portail direct sans connexion pour les enseignants d'Acquisition de langue (Arabe)
  // Accès strictement limité aux livrets scolaires des élèves (aucun bouton de retour vers le reste du site)
  if (view === AppView.ARABIC_BOOKLET_PORTAL || isArabicBookletDirectUrl()) {
    return (
      <ArabicBookletTeacherPortal
        initialGrade={arabicPortalParams.grade}
        initialTerm={arabicPortalParams.term}
        lockGrade={arabicPortalParams.lockGrade}
      />
    );
  }

  // Portail direct sans connexion pour les enseignants d'Acquisition de langues (Anglais)
  // Accès strictement limité aux livrets scolaires des élèves (aucun bouton de retour vers le reste du site)
  if (view === AppView.ENGLISH_BOOKLET_PORTAL || isEnglishBookletDirectUrl()) {
    return (
      <EnglishBookletTeacherPortal
        initialGrade={arabicPortalParams.grade}
        initialTerm={arabicPortalParams.term}
        lockGrade={arabicPortalParams.lockGrade}
      />
    );
  }

  if (!isAuthenticated) {
    return (
      <AuthenticationScreen
        notice={authNotice}
        onAuthenticated={handleAuthenticated}
        onGoToStudentPortal={() => {
          setView(AppView.STUDENT_PORTAL);
          localStorage.setItem('currentView', AppView.STUDENT_PORTAL);
        }}
      />
    );
  }

  if (view === AppView.TEACHER_EVALUATIONS) {
    return (
      <ErrorBoundary
        fallbackTitle="Erreur d'affichage du gestionnaire d'évaluations électroniques"
        onReset={() => {
          const nextView = session ? AppView.DASHBOARD : AppView.HOME;
          setView(nextView);
          localStorage.setItem('currentView', nextView);
        }}
      >
        <TeacherEvaluationsManager
          currentSubject={session?.subject}
          currentGrade={session?.grade}
          allUnitPlans={currentPlans}
          currentUser={currentUser}
          onClose={() => {
            const nextView = session ? AppView.DASHBOARD : AppView.HOME;
            setView(nextView);
            localStorage.setItem('currentView', nextView);
          }}
          onOpenStudentPortal={(code) => {
            setInitialStudentCode(code);
            setView(AppView.STUDENT_PORTAL);
          }}
        />
      </ErrorBoundary>
    );
  }

  if (view === AppView.STUDENT_BOOKLETS) {
    return (
      <StudentBookletsManager
        currentUser={currentUser}
        initialGrade={bookletGrade || session?.grade || 'PEI 4'}
        onClose={() => {
          const nextView = session && session.subject && session.grade ? AppView.DASHBOARD : AppView.HOME;
          setView(nextView);
          localStorage.setItem('currentView', nextView);
        }}
      />
    );
  }

  if (view === AppView.HOME) {
    return (
      <HomeScreen
        onSelectSubjectGrade={handleSelectSubjectGrade}
        onLogout={handleLogout}
        onGoToExams={handleGoToExams}
        onGoToBooklets={(grade) => {
          if (grade) setBookletGrade(grade);
          setView(AppView.STUDENT_BOOKLETS);
          localStorage.setItem('currentView', AppView.STUDENT_BOOKLETS);
        }}
        onOpenEvaluationsManager={() => {
          setView(AppView.TEACHER_EVALUATIONS);
          localStorage.setItem('currentView', AppView.TEACHER_EVALUATIONS);
        }}
        onGoToStudentPortal={() => {
          setView(AppView.STUDENT_PORTAL);
          localStorage.setItem('currentView', AppView.STUDENT_PORTAL);
        }}
        currentUser={currentUser}
      />
    );
  }

  if (view === AppView.EXAMS_WIZARD) {
    return <ExamsWizard onBack={handleBackToHome} />;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {view === AppView.DASHBOARD && session ? (
        <Dashboard
          currentSubject={session.subject}
          currentGrade={session.grade}
          plans={currentPlans}
          onCreateNew={handleCreateNew}
          onEdit={handleEdit}
          onDelete={handleDelete}
          onAddPlans={handleAddPlans}
          onAddSingleUnit={handleAddSingleUnit}
          onUpdateUnit={handleUpdateUnit}
          onLogout={handleBackToHome}
          onGoToBooklets={() => {
            if (session?.grade) setBookletGrade(session.grade);
            setView(AppView.STUDENT_BOOKLETS);
            localStorage.setItem('currentView', AppView.STUDENT_BOOKLETS);
          }}
          currentUser={currentUser}
        />
      ) : (
        <div className="p-4 md:p-8">
          <ErrorBoundary
            fallbackTitle="Erreur lors de l'affichage du formulaire d'unité"
            onReset={handleCancel}
          >
            <UnitPlanForm
              initialPlan={editingPlan || undefined}
              onSave={handleSavePlan}
              onCancel={handleCancel}
            />
          </ErrorBoundary>
        </div>
      )}
    </div>
  );
};

export default App;
