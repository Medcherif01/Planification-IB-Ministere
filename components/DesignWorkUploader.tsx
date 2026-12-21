import React, { useRef, useState } from 'react';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import {
  FolderOpen,
  Upload,
  Link as LinkIcon,
  ExternalLink,
  Trash2,
  Copy,
  Check,
  Image as ImageIcon,
  Film,
  FileText,
  Download,
  CloudCheck,
  HardDrive,
  AlertCircle,
  Loader2,
  FolderArchive,
  Camera,
  Palette,
} from 'lucide-react';
import { DesignStudentAttachment } from '../types';
import {
  DESIGN_DRIVE_FOLDER_URL,
  formatDesignDossierTitle,
  syncDesignFileToAdminDrive,
} from '../services/onlineEvaluationService';
import { convertGoogleDriveUrl, extractGoogleDriveId } from '../services/studentRosterService';
import GeometricDrawingModal from './GeometricDrawingModal';
import { PhoneCameraCaptureModal } from './ArtworkDrawingOrPhotoPicker';

interface DesignWorkUploaderProps {
  attachments: DesignStudentAttachment[];
  studentName: string;
  unitNumber?: string | number;
  unitTitle?: string;
  dossierTitle?: string;
  readOnly?: boolean;
  onChange?: (next: DesignStudentAttachment[]) => void;
}

const MAX_INLINE_FILE_BYTES = 8 * 1024 * 1024; // 8 Mo max en pièce jointe directe

const ALLOWED_DOCUMENT_EXTENSIONS = [
  '.pdf',
  '.doc',
  '.docx',
  '.ppt',
  '.pptx',
  '.xls',
  '.xlsx',
  '.odt',
  '.odp',
  '.ods',
  '.txt',
  '.csv',
  '.zip',
  '.svg',
  '.stl',
  '.obj',
  '.dxf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.mp4',
  '.webm',
  '.mov',
];

function sanitizePathSegment(value: string, fallback: string): string {
  const cleaned = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
  return cleaned || fallback;
}

function compressImageToDataUrl(file: File, maxDimension = 1400, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossible de lire le fichier image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Image invalide.'));
      };
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxDimension || height > maxDimension) {
            if (width >= height) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            } else {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(typeof reader.result === 'string' ? reader.result : '');
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          resolve(canvas.toDataURL(mime, mime === 'image/jpeg' ? quality : undefined));
        } catch {
          resolve(typeof reader.result === 'string' ? reader.result : '');
        }
      };
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.readAsDataURL(file);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossible de lire le fichier sélectionné.'));
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

function isAllowedDesignFile(file: File): boolean {
  if (file.type.startsWith('image/') || file.type.startsWith('video/')) return true;
  if (
    file.type === 'application/pdf' ||
    file.type.includes('word') ||
    file.type.includes('presentation') ||
    file.type.includes('powerpoint') ||
    file.type.includes('spreadsheet') ||
    file.type.includes('excel') ||
    file.type.includes('zip') ||
    file.type === 'text/plain' ||
    file.type === 'text/csv'
  ) {
    return true;
  }
  const lowerName = file.name.toLowerCase();
  return ALLOWED_DOCUMENT_EXTENSIONS.some(ext => lowerName.endsWith(ext));
}

function dataUrlToBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

export const DesignWorkUploader: React.FC<DesignWorkUploaderProps> = ({
  attachments,
  studentName,
  unitNumber,
  unitTitle,
  dossierTitle,
  readOnly = false,
  onChange,
}) => {
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [copiedFolder, setCopiedFolder] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [isDrawingModalOpen, setIsDrawingModalOpen] = useState(false);
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
  const [notice, setNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const phoneCameraInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveDossierName =
    dossierTitle?.trim() || formatDesignDossierTitle(unitTitle || '', unitNumber);
  const cleanStudent = (studentName || 'Eleve').trim();
  const recommendedFolderName = `${cleanStudent} / ${effectiveDossierName}`;

  const handleCopyFolderLabel = async () => {
    try {
      await navigator.clipboard.writeText(recommendedFolderName);
      setCopiedFolder(true);
      setTimeout(() => setCopiedFolder(false), 2200);
    } catch {
      setNotice({
        type: 'info',
        text: `Nom du dossier sur le Drive Admin : ${recommendedFolderName}`,
      });
    }
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0 || !onChange) return;

    setIsImporting(true);
    setNotice(null);
    const added: DesignStudentAttachment[] = [];
    const warnings: string[] = [];
    let driveSyncedCount = 0;

    try {
      for (const file of files) {
        const isImg = file.type.startsWith('image/');
        const isVid = file.type.startsWith('video/');

        if (!isAllowedDesignFile(file)) {
          warnings.push(
            `« ${file.name} » ignoré (formats acceptés : images, vidéos, PDF, Word, PowerPoint, Excel, ZIP, SVG, 3D).`
          );
          continue;
        }

        if (!isImg && file.size > MAX_INLINE_FILE_BYTES) {
          warnings.push(
            `« ${file.name} » (${formatFileSize(file.size)}) dépasse 8 Mo : déposez ce fichier directement dans le dossier Google Drive ci-dessus puis collez son lien ici.`
          );
          continue;
        }

        const dataUrl = isImg
          ? await compressImageToDataUrl(file)
          : await readFileAsDataUrl(file);

        const syncResult = await syncDesignFileToAdminDrive({
          studentName: cleanStudent,
          dossierName: effectiveDossierName,
          folderPath: recommendedFolderName,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          dataUrl,
        });

        if (syncResult.synced) {
          driveSyncedCount += 1;
        }

        added.push({
          id: `des_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          fileType: isImg ? 'image' : isVid ? 'video' : 'document',
          mimeType: file.type || 'application/octet-stream',
          dataUrl,
          sizeBytes: file.size,
          driveFolderLabel: syncResult.folderPath || recommendedFolderName,
          driveSyncStatus: syncResult.synced ? 'synced' : 'saved_server',
          driveFileUrl: syncResult.driveFileUrl,
          uploadedAt: new Date().toISOString(),
        });
      }

      if (added.length > 0) {
        onChange([...attachments, ...added]);
        const syncMsg =
          driveSyncedCount > 0
            ? `${driveSyncedCount} fichier(s) transféré(s) automatiquement dans le Drive de l'administrateur sous « ${recommendedFolderName} ».`
            : `${added.length} travail(aux) importé(s) et classé(s) sous « ${recommendedFolderName} » (synchronisés dans votre dossier de conception).`;
        setNotice({
          type: warnings.length > 0 ? 'error' : 'info',
          text: warnings.length > 0 ? `${syncMsg} ${warnings.join(' ')}` : syncMsg,
        });
      } else if (warnings.length > 0) {
        setNotice({ type: 'error', text: warnings.join(' ') });
      }
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || "Erreur lors de l'importation du fichier.",
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleAttachCapturedImage = async (dataUrl: string, fileName: string, sourceLabel: string) => {
    if (!dataUrl || !onChange) return;
    setIsImporting(true);
    setNotice(null);
    try {
      const mimeType = dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg';
      const syncResult = await syncDesignFileToAdminDrive({
        studentName: cleanStudent,
        dossierName: effectiveDossierName,
        folderPath: recommendedFolderName,
        fileName,
        mimeType,
        dataUrl,
      });

      const approxBytes = Math.round((dataUrl.length * 3) / 4);
      const newAttachment: DesignStudentAttachment = {
        id: `des_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        name: fileName,
        fileType: 'image',
        mimeType,
        dataUrl,
        sizeBytes: approxBytes,
        driveFolderLabel: syncResult.folderPath || recommendedFolderName,
        driveSyncStatus: syncResult.synced ? 'synced' : 'saved_server',
        driveFileUrl: syncResult.driveFileUrl,
        uploadedAt: new Date().toISOString(),
      };

      onChange([...attachments, newAttachment]);
      setNotice({
        type: 'info',
        text: syncResult.synced
          ? `${sourceLabel} transféré automatiquement dans le Drive Admin sous « ${recommendedFolderName} ».`
          : `${sourceLabel} enregistré dans votre dossier de conception sous « ${recommendedFolderName} ».`,
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || "Erreur lors de l'enregistrement de l'image.",
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handlePhoneCameraClick = () => {
    const isLikelyMobilePhone =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    if (isLikelyMobilePhone && phoneCameraInputRef.current) {
      phoneCameraInputRef.current.click();
    } else {
      setIsCameraModalOpen(true);
    }
  };

  const handleAddDriveLink = async () => {
    const cleanUrl = linkUrl.trim();
    if (!cleanUrl || !onChange) return;
    if (!/^https?:\/\//i.test(cleanUrl)) {
      setNotice({
        type: 'error',
        text: 'Veuillez coller un lien valide commençant par https://...',
      });
      return;
    }

    const fileName =
      linkTitle.trim() ||
      (cleanUrl.includes('drive.google.com')
        ? 'Travail Google Drive (Document / Média)'
        : 'Lien vers mon travail Design');

    const syncResult = await syncDesignFileToAdminDrive({
      studentName: cleanStudent,
      dossierName: effectiveDossierName,
      folderPath: recommendedFolderName,
      fileName,
      url: cleanUrl,
    });

    const newItem: DesignStudentAttachment = {
      id: `des_link_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: fileName,
      fileType: 'drive_link',
      url: cleanUrl,
      driveFolderLabel: syncResult.folderPath || recommendedFolderName,
      driveSyncStatus: syncResult.synced ? 'synced' : 'saved_server',
      driveFileUrl: syncResult.driveFileUrl || cleanUrl,
      uploadedAt: new Date().toISOString(),
    };

    onChange([...attachments, newItem]);
    setLinkUrl('');
    setLinkTitle('');
    setNotice({
      type: 'info',
      text: syncResult.synced
        ? `Lien enregistré et indexé sur le Drive de l'administrateur sous « ${recommendedFolderName} ».`
        : `Lien ajouté et classé sous « ${recommendedFolderName} ».`,
    });
  };

  const handleRemove = (id: string) => {
    if (!onChange) return;
    onChange(attachments.filter(item => item.id !== id));
  };

  const handleDownloadStructuredZip = async () => {
    if (attachments.length === 0) return;
    setIsExportingZip(true);
    setNotice(null);
    try {
      const zip = new JSZip();
      const studentFolder = sanitizePathSegment(cleanStudent, 'Eleve');
      const dossierFolder = sanitizePathSegment(effectiveDossierName, 'Dossier_de_conception');
      const rootDir = zip.folder(`${studentFolder}/${dossierFolder}`);

      if (!rootDir) {
        throw new Error("Impossible d'initialiser l'archive ZIP.");
      }

      const externalLinks: string[] = [];
      const usedNames = new Set<string>();

      for (const item of attachments) {
        if (item.dataUrl) {
          let safeName = sanitizePathSegment(item.name, `fichier_${item.id}`);
          if (usedNames.has(safeName)) {
            const dotIdx = safeName.lastIndexOf('.');
            const base = dotIdx > 0 ? safeName.slice(0, dotIdx) : safeName;
            const ext = dotIdx > 0 ? safeName.slice(dotIdx) : '';
            safeName = `${base}_${item.id.slice(-4)}${ext}`;
          }
          usedNames.add(safeName);
          rootDir.file(safeName, dataUrlToBase64(item.dataUrl), { base64: true });
        } else if (item.url) {
          externalLinks.push(`- ${item.name} : ${item.url}`);
        }
      }

      const summaryLines = [
        `Dossier de conception : ${effectiveDossierName}`,
        `Élève : ${cleanStudent}`,
        `Classement Google Drive Admin : ${recommendedFolderName}`,
        `Dossier Drive cible : ${DESIGN_DRIVE_FOLDER_URL}`,
        `Nombre total de pièces : ${attachments.length}`,
        '',
        ...(externalLinks.length > 0
          ? ['Liens externes / Google Drive joints :', ...externalLinks]
          : ['Tous les fichiers importés sont inclus dans ce dossier.']),
      ];
      rootDir.file('RESUME_DOSSIER_CONCEPTION.txt', summaryLines.join('\n'));

      const blob = await zip.generateAsync({ type: 'blob' });
      saveAs(blob, `${studentFolder}__${dossierFolder}.zip`);
      setNotice({
        type: 'info',
        text: `Archive ZIP téléchargée avec l'arborescence « ${studentFolder}/${dossierFolder}/ » prête à déposer dans le Drive Admin.`,
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || "Erreur lors de la création de l'archive ZIP.",
      });
    } finally {
      setIsExportingZip(false);
    }
  };

  return (
    <div className="bg-gradient-to-br from-teal-50/90 via-cyan-50/70 to-indigo-50/80 border-2 border-teal-300 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-teal-200 pb-3">
        <div>
          <h3 className="text-sm sm:text-base font-black text-teal-950 flex items-center gap-2">
            <FolderOpen size={18} className="text-teal-700 flex-shrink-0" />
            <span>
              {readOnly
                ? `📁 Travaux joints au Dossier de conception — ${cleanStudent} (${attachments.length})`
                : '📁 Dessiner directement, importer de mon ordinateur ou prendre une photo (Caméra téléphone)'}
            </span>
          </h3>
          <p className="text-xs text-teal-900/80 mt-0.5">
            {readOnly
              ? `Classement automatique sur le Drive Admin : ${recommendedFolderName}`
              : 'Réalisez votre croquis directement sur l’atelier de dessin, importez un fichier depuis votre ordinateur ou prenez une photo avec la caméra de votre téléphone.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {readOnly && attachments.length > 0 && (
            <button
              type="button"
              onClick={handleDownloadStructuredZip}
              disabled={isExportingZip}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl text-xs font-black shadow-xs transition whitespace-nowrap disabled:opacity-50"
            >
              {isExportingZip ? <Loader2 size={14} className="animate-spin" /> : <FolderArchive size={14} />}
              <span>{isExportingZip ? 'Création ZIP...' : 'Télécharger Dossier ZIP (Drive)'}</span>
            </button>
          )}
          <a
            href={DESIGN_DRIVE_FOLDER_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-black shadow-xs transition whitespace-nowrap"
          >
            <ExternalLink size={14} />
            <span>Ouvrir le Drive Admin Design</span>
          </a>
        </div>
      </div>

      {/* Bandeau de nommage exact (Nom de l'élève / Nom du Dossier de conception) */}
      <div className="bg-white/90 border border-teal-200 rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <span className="text-[10px] font-black uppercase tracking-wide text-teal-700 block">
            Classement automatique sur le Drive Admin (Nom de l’élève / Dossier de conception) :
          </span>
          <span className="font-mono font-bold text-slate-900 break-all">{recommendedFolderName}</span>
        </div>
        {!readOnly && (
          <button
            type="button"
            onClick={handleCopyFolderLabel}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 rounded-xl font-bold text-[11px] transition flex-shrink-0"
          >
            {copiedFolder ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
            <span>{copiedFolder ? 'Chemin copié !' : 'Copier le chemin Drive'}</span>
          </button>
        )}
      </div>

      {/* Contrôles d'import (uniquement en mode élève actif) */}
      {!readOnly && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Choix 1 : Dessiner directement */}
            <div className="bg-white border border-teal-200 rounded-2xl p-4 space-y-2.5 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                  <Palette size={14} className="text-teal-700" />
                  <span>1. Dessiner directement</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Réalisez votre croquis, plan ou maquette directement sur la toile interactive (couleurs, formes, règle, compas).
                </p>
              </div>
              <button
                type="button"
                disabled={isImporting}
                onClick={() => setIsDrawingModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-black shadow-xs transition disabled:opacity-50"
              >
                <Palette size={14} />
                <span>Ouvrir l’atelier de dessin</span>
              </button>
            </div>

            {/* Choix 2 : Importer depuis l'ordinateur */}
            <div className="bg-white border border-cyan-200 rounded-2xl p-4 space-y-2.5 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                  <Upload size={14} className="text-cyan-700" />
                  <span>2. Importer depuis mon ordinateur</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Images, croquis scannés, vidéos, PDF, Word, PowerPoint, fichiers 3D/SVG ou ZIP (≤ 8 Mo).
                </p>
              </div>
              <label className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-700 hover:to-indigo-700 text-white rounded-xl text-xs font-black cursor-pointer shadow-xs transition">
                {isImporting ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                <span>{isImporting ? 'Importation...' : 'Choisir sur l’ordinateur'}</span>
                <input
                  type="file"
                  accept="image/*,video/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.odt,.odp,.ods,.txt,.csv,.zip,.svg,.stl,.obj,.dxf"
                  multiple
                  disabled={isImporting}
                  onChange={handleFilesSelected}
                  className="hidden"
                />
              </label>
            </div>

            {/* Choix 3 : Prendre une photo avec la caméra du téléphone */}
            <div className="bg-white border border-purple-200 rounded-2xl p-4 space-y-2.5 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                  <Camera size={14} className="text-purple-700" />
                  <span>3. Photo via caméra téléphone</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Photographiez directement votre dessin sur papier ou votre prototype avec la caméra de votre téléphone.
                </p>
              </div>
              <button
                type="button"
                disabled={isImporting}
                onClick={handlePhoneCameraClick}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black shadow-xs transition disabled:opacity-50"
              >
                <Camera size={14} />
                <span>Prendre une photo (Caméra)</span>
              </button>
              <input
                ref={phoneCameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                disabled={isImporting}
                onChange={handleFilesSelected}
                className="hidden"
              />
            </div>
          </div>

          {/* Option 4 : Coller un lien Google Drive (fichiers volumineux / vidéos lourdes) */}
          <div className="bg-white border border-indigo-200 rounded-2xl p-4 space-y-2.5">
            <div className="text-xs font-black text-slate-900 flex items-center gap-1.5">
              <LinkIcon size={14} className="text-indigo-700" />
              <span>4. Joindre un lien Google Drive (vidéos ou fichiers &gt; 8 Mo)</span>
            </div>
            <div className="space-y-2">
              <input
                type="text"
                value={linkTitle}
                onChange={e => setLinkTitle(e.target.value)}
                placeholder="Nom du travail (ex: Vidéo démonstration prototype final)"
                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 focus:border-indigo-500 rounded-xl text-xs outline-none"
              />
              <div className="flex gap-2">
                <input
                  type="url"
                  value={linkUrl}
                  onChange={e => setLinkUrl(e.target.value)}
                  placeholder="Collez le lien de partage Google Drive (https://drive.google.com/...)"
                  className="flex-1 px-3 py-1.5 bg-slate-50 border border-slate-300 focus:border-indigo-500 rounded-xl text-xs outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddDriveLink}
                  disabled={!linkUrl.trim()}
                  className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black disabled:opacity-40 transition whitespace-nowrap"
                >
                  + Ajouter
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {notice && (
        <div
          className={`p-3 rounded-xl text-xs font-semibold flex items-start gap-2 border ${
            notice.type === 'error'
              ? 'bg-rose-50 text-rose-800 border-rose-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          <AlertCircle size={15} className="flex-shrink-0 mt-0.5" />
          <span>{notice.text}</span>
        </div>
      )}

      {/* Liste visuelle des travaux importés */}
      {attachments.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {attachments.map(item => {
            const driveId = item.url ? extractGoogleDriveId(item.url) : null;
            const imgSrc =
              item.dataUrl ||
              (item.url && item.fileType === 'image' ? convertGoogleDriveUrl(item.url) : undefined);
            const openUrl = item.driveFileUrl || item.url;

            return (
              <div
                key={item.id}
                className="bg-white border border-slate-200 rounded-2xl p-3 shadow-2xs flex flex-col justify-between gap-2"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                            item.fileType === 'image'
                              ? 'bg-teal-100 text-teal-800'
                              : item.fileType === 'video'
                              ? 'bg-purple-100 text-purple-800'
                              : item.fileType === 'document'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {item.fileType === 'image' ? (
                            <><ImageIcon size={11} /> Image</>
                          ) : item.fileType === 'video' ? (
                            <><Film size={11} /> Vidéo</>
                          ) : item.fileType === 'document' ? (
                            <><FileText size={11} /> Document</>
                          ) : (
                            <><LinkIcon size={11} /> Lien Drive</>
                          )}
                        </span>

                        {item.driveSyncStatus === 'synced' ? (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9px] font-black bg-emerald-100 text-emerald-800">
                            <CloudCheck size={10} /> Drive Admin
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-slate-100 text-slate-600">
                            <HardDrive size={10} /> Enregistré
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-bold text-slate-900 mt-1 break-words">{item.name}</p>
                      {item.sizeBytes ? (
                        <p className="text-[10px] text-slate-400">{formatFileSize(item.sizeBytes)}</p>
                      ) : null}
                    </div>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => handleRemove(item.id)}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition flex-shrink-0"
                        title="Retirer ce fichier"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>

                  {/* Prévisualisation média / document */}
                  {item.fileType === 'image' && imgSrc && (
                    <img
                      src={imgSrc}
                      alt={item.name}
                      className="w-full h-40 object-contain bg-slate-50 rounded-xl border border-slate-200"
                    />
                  )}

                  {item.fileType === 'video' && (item.dataUrl || item.url) && (
                    <video
                      controls
                      src={item.dataUrl || item.url}
                      className="w-full h-40 rounded-xl bg-black border border-slate-200"
                    />
                  )}

                  {item.fileType === 'document' && (
                    <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl flex items-center gap-2.5 text-amber-950">
                      <FileText size={22} className="text-amber-600 flex-shrink-0" />
                      <div className="min-w-0 text-[11px]">
                        <p className="font-bold truncate">{item.name}</p>
                        <p className="text-[10px] text-amber-800/80 truncate">
                          {item.driveFolderLabel || recommendedFolderName}
                        </p>
                      </div>
                    </div>
                  )}

                  {item.fileType === 'drive_link' && item.url && (
                    driveId ? (
                      <iframe
                        src={`https://drive.google.com/file/d/${driveId}/preview`}
                        className="w-full h-40 rounded-xl border border-slate-200 bg-slate-900"
                        allow="autoplay"
                        allowFullScreen
                        title={item.name}
                      />
                    ) : (
                      <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl text-[11px] text-blue-900 break-all">
                        {item.url}
                      </div>
                    )
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {item.dataUrl && (
                    <a
                      href={item.dataUrl}
                      download={item.name}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 rounded-lg text-[11px] font-bold transition"
                    >
                      <Download size={12} />
                      <span>Télécharger</span>
                    </a>
                  )}
                  {openUrl && (
                    <a
                      href={openUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-blue-50 text-blue-800 rounded-lg text-[11px] font-bold transition"
                    >
                      <ExternalLink size={12} />
                      <span>Ouvrir Drive</span>
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="text-center py-4 bg-white/70 rounded-2xl border border-dashed border-teal-300 text-xs text-slate-500">
          {readOnly
            ? "Aucun fichier ou lien Design n'a été joint à ce dossier de conception."
            : 'Aucun travail joint pour le moment. Vous pouvez dessiner directement, importer un fichier depuis votre ordinateur ou prendre une photo avec votre téléphone ci-dessus.'}
        </div>
      )}

      {!readOnly && (
        <>
          <GeometricDrawingModal
            isOpen={isDrawingModalOpen}
            onClose={() => setIsDrawingModalOpen(false)}
            subject="Design"
            questionLabel={effectiveDossierName}
            onSaveDrawing={dataUrl => {
              setIsDrawingModalOpen(false);
              const fileName = `croquis_design_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
              handleAttachCapturedImage(dataUrl, fileName, 'Votre dessin');
            }}
          />
          <PhoneCameraCaptureModal
            isOpen={isCameraModalOpen}
            onClose={() => setIsCameraModalOpen(false)}
            onCaptureDataUrl={(dataUrl, fileName) => {
              handleAttachCapturedImage(
                dataUrl,
                fileName || `photo_design_${Date.now()}.jpg`,
                'Votre photo'
              );
            }}
          />
        </>
      )}
    </div>
  );
};

export default DesignWorkUploader;
