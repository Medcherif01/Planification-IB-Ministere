import React, { useState } from 'react';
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
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { DesignStudentAttachment } from '../types';
import { DESIGN_DRIVE_FOLDER_URL } from '../services/onlineEvaluationService';
import { convertGoogleDriveUrl, extractGoogleDriveId } from '../services/studentRosterService';

interface DesignWorkUploaderProps {
  attachments: DesignStudentAttachment[];
  studentName: string;
  unitNumber?: string | number;
  unitTitle?: string;
  readOnly?: boolean;
  onChange?: (next: DesignStudentAttachment[]) => void;
}

const MAX_INLINE_VIDEO_BYTES = 8 * 1024 * 1024; // 8 Mo max en pièce jointe directe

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
    reader.onerror = () => reject(new Error('Impossible de lire le fichier vidéo.'));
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

export const DesignWorkUploader: React.FC<DesignWorkUploaderProps> = ({
  attachments,
  studentName,
  unitNumber,
  unitTitle,
  readOnly = false,
  onChange,
}) => {
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [copiedFolder, setCopiedFolder] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [notice, setNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  const safeUnitLabel = unitTitle
    ? `Unité ${unitNumber || '1'} - ${unitTitle}`
    : `Unité ${unitNumber || '1'}`;
  const recommendedFolderName = `${(studentName || 'Eleve').trim()} — ${safeUnitLabel}`;

  const handleCopyFolderLabel = async () => {
    try {
      await navigator.clipboard.writeText(recommendedFolderName);
      setCopiedFolder(true);
      setTimeout(() => setCopiedFolder(false), 2200);
    } catch {
      setNotice({ type: 'info', text: `Nom du dossier à créer sur Drive : ${recommendedFolderName}` });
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

    try {
      for (const file of files) {
        const isImg = file.type.startsWith('image/');
        const isVid = file.type.startsWith('video/');

        if (!isImg && !isVid) {
          warnings.push(`« ${file.name} » ignoré (formats acceptés : images et vidéos).`);
          continue;
        }

        if (isVid && file.size > MAX_INLINE_VIDEO_BYTES) {
          warnings.push(
            `« ${file.name} » (${formatFileSize(file.size)}) dépasse 8 Mo : déposez cette vidéo directement dans le dossier Google Drive ci-dessus puis collez son lien ici.`
          );
          continue;
        }

        const dataUrl = isImg
          ? await compressImageToDataUrl(file)
          : await readFileAsDataUrl(file);

        added.push({
          id: `des_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          fileType: isImg ? 'image' : 'video',
          mimeType: file.type,
          dataUrl,
          sizeBytes: file.size,
          driveFolderLabel: recommendedFolderName,
          uploadedAt: new Date().toISOString(),
        });
      }

      if (added.length > 0) {
        onChange([...attachments, ...added]);
        setNotice({
          type: warnings.length > 0 ? 'error' : 'info',
          text:
            warnings.length > 0
              ? `${added.length} fichier(s) importé(s). ${warnings.join(' ')}`
              : `${added.length} travail(aux) importé(s) et enregistré(s) dans votre copie Design.`,
        });
      } else if (warnings.length > 0) {
        setNotice({ type: 'error', text: warnings.join(' ') });
      }
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || "Erreur lors de l'importation du fichier." });
    } finally {
      setIsImporting(false);
    }
  };

  const handleAddDriveLink = () => {
    const cleanUrl = linkUrl.trim();
    if (!cleanUrl || !onChange) return;
    if (!/^https?:\/\//i.test(cleanUrl)) {
      setNotice({ type: 'error', text: 'Veuillez coller un lien valide commençant par https://...' });
      return;
    }

    const newItem: DesignStudentAttachment = {
      id: `des_link_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: linkTitle.trim() || (cleanUrl.includes('drive.google.com') ? 'Travail Google Drive (Image / Vidéo)' : 'Lien vers mon travail Design'),
      fileType: 'drive_link',
      url: cleanUrl,
      driveFolderLabel: recommendedFolderName,
      uploadedAt: new Date().toISOString(),
    };

    onChange([...attachments, newItem]);
    setLinkUrl('');
    setLinkTitle('');
    setNotice({ type: 'info', text: 'Lien ajouté et sauvegardé dans votre copie Design.' });
  };

  const handleRemove = (id: string) => {
    if (!onChange) return;
    onChange(attachments.filter(item => item.id !== id));
  };

  return (
    <div className="bg-gradient-to-br from-teal-50/90 via-cyan-50/70 to-indigo-50/80 border-2 border-teal-300 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-teal-200 pb-3">
        <div>
          <h3 className="text-sm sm:text-base font-black text-teal-950 flex items-center gap-2">
            <FolderOpen size={18} className="text-teal-700 flex-shrink-0" />
            <span>
              {readOnly
                ? `📁 Travaux Design importés par ${studentName || "l'élève"} (${attachments.length})`
                : '📁 Importer mes travaux Design (Images, Vidéos & Dossier Google Drive)'}
            </span>
          </h3>
          <p className="text-xs text-teal-900/80 mt-0.5">
            {readOnly
              ? `Dossier de classement recommandé sur Google Drive : ${recommendedFolderName}`
              : 'Importez vos photos, prototypes, maquettes ou vidéos dans votre copie, ou déposez-les dans le dossier Google Drive de la classe sous votre nom et votre unité.'}
          </p>
        </div>

        <a
          href={DESIGN_DRIVE_FOLDER_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-black shadow-xs transition whitespace-nowrap"
        >
          <ExternalLink size={14} />
          <span>Ouvrir le Dossier Drive Design</span>
        </a>
      </div>

      {/* Bandeau de nommage exact (Nom de l'élève + Unité) */}
      <div className="bg-white/90 border border-teal-200 rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <span className="text-[10px] font-black uppercase tracking-wide text-teal-700 block">
            Classement Google Drive (sous votre nom et votre unité) :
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
            <span>{copiedFolder ? 'Nom copié !' : 'Copier le nom du dossier'}</span>
          </button>
        )}
      </div>

      {/* Contrôles d'import (uniquement en mode élève actif) */}
      {!readOnly && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Option 1 : Importer des images ou vidéos depuis l'appareil */}
          <div className="bg-white border border-teal-200 rounded-2xl p-4 space-y-2.5">
            <div className="text-xs font-black text-slate-900 flex items-center gap-1.5">
              <Upload size={14} className="text-teal-700" />
              <span>1. Importer des images ou vidéos depuis cet appareil</span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Sélectionnez une ou plusieurs photos (croquis, maquettes, captures) ou courtes vidéos (≤ 8 Mo). Vos fichiers sont sauvegardés automatiquement pour reprise ultérieure.
            </p>
            <label className="inline-flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-teal-600 to-cyan-600 hover:from-teal-700 hover:to-cyan-700 text-white rounded-xl text-xs font-black cursor-pointer shadow-xs transition">
              {isImporting ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
              <span>{isImporting ? 'Importation en cours...' : 'Choisir des images / vidéos'}</span>
              <input
                type="file"
                accept="image/*,video/*"
                multiple
                disabled={isImporting}
                onChange={handleFilesSelected}
                className="hidden"
              />
            </label>
          </div>

          {/* Option 2 : Coller un lien Google Drive (notamment pour les vidéos lourdes) */}
          <div className="bg-white border border-indigo-200 rounded-2xl p-4 space-y-2.5">
            <div className="text-xs font-black text-slate-900 flex items-center gap-1.5">
              <LinkIcon size={14} className="text-indigo-700" />
              <span>2. Joindre un lien Google Drive (vidéos volumineuses ou dossier)</span>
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

            return (
              <div
                key={item.id}
                className="bg-white border border-slate-200 rounded-2xl p-3 shadow-2xs flex flex-col justify-between gap-2"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                          item.fileType === 'image'
                            ? 'bg-teal-100 text-teal-800'
                            : item.fileType === 'video'
                            ? 'bg-purple-100 text-purple-800'
                            : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {item.fileType === 'image' ? (
                          <><ImageIcon size={11} /> Image</>
                        ) : item.fileType === 'video' ? (
                          <><Film size={11} /> Vidéo</>
                        ) : (
                          <><LinkIcon size={11} /> Lien Drive</>
                        )}
                      </span>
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

                  {/* Prévisualisation média */}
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

                {item.url && (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-blue-50 text-blue-800 rounded-lg text-[11px] font-bold transition"
                  >
                    <ExternalLink size={12} />
                    <span>Ouvrir le lien</span>
                  </a>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="text-center py-4 bg-white/70 rounded-2xl border border-dashed border-teal-300 text-xs text-slate-500">
          {readOnly
            ? "Aucun fichier ou lien Design n'a été joint à cette copie."
            : 'Aucun travail importé pour le moment. Vous pouvez ajouter vos photos, vidéos ou liens Google Drive ci-dessus.'}
        </div>
      )}
    </div>
  );
};

export default DesignWorkUploader;
