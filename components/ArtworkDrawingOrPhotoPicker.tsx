import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Laptop,
  Loader2,
  Palette,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';

/**
 * Compresse proprement une image (importée depuis l'ordinateur ou photographiée par caméra)
 * en DataURL JPEG/PNG léger et net pour l'affichage et la sauvegarde dans la copie élève.
 */
export function compressStudentArtworkImage(
  fileOrBlob: Blob,
  maxDimension = 1280,
  quality = 0.8
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Impossible de lire l'image sélectionnée."));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) {
        reject(new Error('Image vide ou non valide.'));
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(rawDataUrl);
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
          canvas.width = Math.max(1, width);
          canvas.height = Math.max(1, height);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(fileOrBlob);
  });
}

interface PhoneCameraCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCaptureDataUrl: (dataUrl: string, fileName?: string) => void;
  isEn?: boolean;
  title?: string;
}

/**
 * Modale de prise de photo via la caméra du téléphone / tablette / ordinateur :
 * - Ouvre le flux vidéo en direct (caméra arrière par défaut sur téléphone) avec bascule avant/arrière
 * - Propose aussi un bouton direct vers l'appareil photo natif du téléphone (`capture="environment"`)
 */
export const PhoneCameraCaptureModal: React.FC<PhoneCameraCaptureModalProps> = ({
  isOpen,
  onClose,
  onCaptureDataUrl,
  isEn = false,
  title,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [capturedPreview, setCapturedPreview] = useState<string | null>(null);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => {
        try {
          track.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const startCamera = async (mode: 'environment' | 'user') => {
    stopCameraStream();
    setCameraError(null);
    setCapturedPreview(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setCameraError(
        isEn
          ? 'Live camera preview is not supported in this browser. Use the "Native Phone Camera" button below to take a photo directly.'
          : "L'aperçu caméra en direct n'est pas disponible sur ce navigateur. Utilisez le bouton « Appareil photo du téléphone » ci-dessous pour prendre votre photo directement."
      );
      return;
    }

    setIsStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch {
      // Repli sans contrainte facingMode si l'appareil n'a qu'une seule caméra
      try {
        const fallbackStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        streamRef.current = fallbackStream;
        if (videoRef.current) {
          videoRef.current.srcObject = fallbackStream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        setCameraError(
          isEn
            ? 'Camera access was denied or no camera was detected. You can still tap "Native Phone Camera" below on your smartphone or import a photo from your device.'
            : "Accès caméra refusé ou aucune caméra détectée sur cet appareil. Sur téléphone, utilisez le bouton « Appareil photo du téléphone » ci-dessous, ou importez la photo depuis votre ordinateur."
        );
      }
    } finally {
      setIsStarting(false);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopCameraStream();
      setCapturedPreview(null);
      setCameraError(null);
      return;
    }
    startCamera(facingMode);
    return () => {
      stopCameraStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, facingMode]);

  if (!isOpen) return null;

  const handleSnapPhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const maxDim = 1280;
    let width = video.videoWidth;
    let height = video.videoHeight;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    setCapturedPreview(dataUrl);
    stopCameraStream();
  };

  const handleConfirmPhoto = () => {
    if (!capturedPreview) return;
    const fileName = `photo_travail_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.jpg`;
    onCaptureDataUrl(capturedPreview, fileName);
    stopCameraStream();
    onClose();
  };

  const handleNativeCameraFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressStudentArtworkImage(file);
      onCaptureDataUrl(dataUrl, file.name || `photo_camera_${Date.now()}.jpg`);
      stopCameraStream();
      onClose();
    } catch {
      setCameraError(
        isEn ? 'Unable to read the captured photo.' : 'Impossible de lire la photo capturée.'
      );
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-xl overflow-hidden border border-slate-200 flex flex-col max-h-[92vh]">
        <div className="bg-gradient-to-r from-indigo-700 via-purple-700 to-teal-600 text-white px-5 py-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Camera size={18} className="flex-shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-black truncate">
                {title ||
                  (isEn
                    ? 'Take a Photo of Your Work (Phone Camera)'
                    : 'Prendre une photo de votre travail (Caméra téléphone)')}
              </h3>
              <p className="text-[11px] text-indigo-100 truncate">
                {isEn
                  ? 'Frame your drawing or design clearly in good lighting.'
                  : 'Cadrez bien votre dessin, croquis ou réalisation dans un endroit lumineux.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCameraStream();
              onClose();
            }}
            className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 transition"
            aria-label="Fermer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          {/* Aperçu vidéo en direct ou photo capturée */}
          <div className="relative rounded-2xl overflow-hidden bg-slate-900 border-2 border-slate-200 aspect-[4/3] flex items-center justify-center">
            {capturedPreview ? (
              <img
                src={capturedPreview}
                alt="Photo capturée"
                className="w-full h-full object-contain bg-slate-950"
              />
            ) : cameraError ? (
              <div className="p-6 text-center space-y-3 text-slate-200">
                <Smartphone size={36} className="mx-auto text-teal-400" />
                <p className="text-xs leading-relaxed max-w-sm mx-auto">{cameraError}</p>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                {isStarting && (
                  <div className="absolute inset-0 bg-slate-900/75 flex flex-col items-center justify-center gap-2 text-white text-xs font-bold">
                    <Loader2 size={24} className="animate-spin text-teal-400" />
                    <span>{isEn ? 'Starting camera...' : 'Activation de la caméra...'}</span>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Boutons d'action caméra */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {capturedPreview ? (
              <>
                <button
                  type="button"
                  onClick={() => startCamera(facingMode)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition"
                >
                  <RotateCcw size={14} />
                  <span>{isEn ? 'Retake photo' : 'Reprendre la photo'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPhoto}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-sm transition"
                >
                  <Check size={15} />
                  <span>{isEn ? 'Use this photo' : 'Valider et insérer cette photo'}</span>
                </button>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {!cameraError && (
                    <button
                      type="button"
                      onClick={() => setFacingMode(prev => (prev === 'environment' ? 'user' : 'environment'))}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
                    >
                      <RefreshCw size={13} />
                      <span>
                        {facingMode === 'environment'
                          ? isEn
                            ? 'Switch to front camera'
                            : 'Caméra avant'
                          : isEn
                          ? 'Switch to rear camera'
                          : 'Caméra arrière'}
                      </span>
                    </button>
                  )}

                  {/* Déclencheur appareil photo natif téléphone (iOS / Android) */}
                  <button
                    type="button"
                    onClick={() => nativeCameraInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-black transition"
                  >
                    <Smartphone size={14} />
                    <span>
                      {isEn ? 'Open Phone Camera App' : 'Appareil photo du téléphone'}
                    </span>
                  </button>
                  <input
                    ref={nativeCameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleNativeCameraFile}
                    className="hidden"
                  />
                </div>

                {!cameraError && (
                  <button
                    type="button"
                    onClick={handleSnapPhoto}
                    disabled={isStarting}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-teal-600 to-indigo-600 hover:from-teal-700 hover:to-indigo-700 text-white rounded-xl text-xs font-black shadow-md transition disabled:opacity-50"
                  >
                    <Camera size={15} />
                    <span>{isEn ? 'Take Photo' : 'Prendre la photo'}</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface ArtworkDrawingOrPhotoPickerProps {
  imageDataUrl?: string;
  onOpenDrawingStudio: () => void;
  onAttachImage: (dataUrl: string) => void;
  onRemoveImage: () => void;
  isEn?: boolean;
  isDesign?: boolean;
  compact?: boolean;
  title?: string;
  subtitle?: string;
}

/**
 * Sélecteur complet 3 choix pour les travaux d'Arts nécessitant un dessin ou de Design :
 * 1. Dessiner directement (studio interactif)
 * 2. Importer son travail depuis son ordinateur
 * 3. Prendre une photo directement avec la caméra de son téléphone
 */
export const ArtworkDrawingOrPhotoPicker: React.FC<ArtworkDrawingOrPhotoPickerProps> = ({
  imageDataUrl,
  onOpenDrawingStudio,
  onAttachImage,
  onRemoveImage,
  isEn = false,
  isDesign = false,
  compact = false,
  title,
  subtitle,
}) => {
  const computerInputRef = useRef<HTMLInputElement | null>(null);
  const mobileCameraInputRef = useRef<HTMLInputElement | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg(
        isEn
          ? 'Please select an image file (JPG, PNG, WEBP...).'
          : 'Veuillez sélectionner une image (JPG, PNG, WEBP...).'
      );
      return;
    }
    setErrorMsg(null);
    setIsProcessing(true);
    try {
      const dataUrl = await compressStudentArtworkImage(file);
      onAttachImage(dataUrl);
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          (isEn ? 'Could not import the image.' : "Impossible d'importer cette image.")
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCameraButtonClick = () => {
    setErrorMsg(null);
    // Sur smartphone/tablette tactile, ouvrir directement la caméra native du téléphone si souhaité,
    // ou la modale caméra qui offre à la fois la vue directe ET le bouton appareil photo natif.
    const isLikelyMobilePhone =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    if (isLikelyMobilePhone && mobileCameraInputRef.current) {
      mobileCameraInputRef.current.click();
    } else {
      setIsCameraModalOpen(true);
    }
  };

  const defaultTitle = isEn
    ? isDesign
      ? 'Design Drawing / Prototype Work'
      : 'Art Drawing / Visual Work'
    : isDesign
    ? 'Réalisation Design — Dessin, Croquis ou Photo'
    : 'Travail d’Art — Dessin, Croquis ou Photo de votre œuvre';

  const defaultSubtitle = isEn
    ? 'Choose how to submit your work: draw directly here, import a file from your computer, or take a photo with your phone camera.'
    : 'Vous avez le choix : dessiner directement ici, importer votre travail depuis votre ordinateur, ou prendre une photo avec la caméra de votre téléphone.';

  return (
    <div
      className={`space-y-3 bg-teal-50/70 border-2 border-teal-300 rounded-2xl ${
        compact ? 'p-3.5' : 'p-4 sm:p-5'
      }`}
    >
      <div>
        <div className="text-xs font-black text-teal-950 uppercase tracking-wide flex items-center gap-1.5">
          <span>{isDesign ? '✏️' : '🎨'}</span>
          <span>{title || defaultTitle}</span>
        </div>
        <p className="text-[11px] sm:text-xs text-teal-900/80 mt-0.5 leading-relaxed">
          {subtitle || defaultSubtitle}
        </p>
      </div>

      {/* 3 choix explicites : Dessiner / Ordinateur / Caméra téléphone */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          onClick={onOpenDrawingStudio}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-black shadow-xs transition"
        >
          <Palette size={15} className="flex-shrink-0" />
          <span>
            {imageDataUrl
              ? isEn
                ? 'Edit / Draw Directly'
                : 'Dessiner / Retoucher'
              : isEn
              ? 'Draw Directly'
              : 'Dessiner directement'}
          </span>
        </button>

        <button
          type="button"
          disabled={isProcessing}
          onClick={() => computerInputRef.current?.click()}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-xs transition disabled:opacity-50"
        >
          {isProcessing ? (
            <Loader2 size={15} className="animate-spin flex-shrink-0" />
          ) : (
            <Laptop size={15} className="flex-shrink-0" />
          )}
          <span>
            {isEn ? 'Import from Computer' : 'Importer (Ordinateur)'}
          </span>
        </button>

        <button
          type="button"
          disabled={isProcessing}
          onClick={handleCameraButtonClick}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black shadow-xs transition disabled:opacity-50"
        >
          <Camera size={15} className="flex-shrink-0" />
          <span>
            {isEn ? 'Photo (Phone Camera)' : 'Photo (Caméra téléphone)'}
          </span>
        </button>
      </div>

      {/* Inputs cachés pour import ordinateur et appareil photo natif mobile */}
      <input
        ref={computerInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileInputChange}
        className="hidden"
      />
      <input
        ref={mobileCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
          {errorMsg}
        </div>
      )}

      {/* Zone d'aperçu du dessin ou de la photo importée */}
      {imageDataUrl ? (
        <div className="bg-white border-2 border-teal-200 rounded-2xl p-3 text-center space-y-2.5 shadow-2xs">
          <img
            src={imageDataUrl}
            alt={isEn ? 'Student drawing or uploaded work' : 'Dessin ou photo du travail élève'}
            className={`${compact ? 'max-h-64' : 'max-h-80'} max-w-full mx-auto rounded-xl border border-slate-200 bg-white`}
          />
          <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
            <button
              type="button"
              onClick={onOpenDrawingStudio}
              className="inline-flex items-center gap-1 text-teal-700 hover:text-teal-900 font-black"
            >
              <Palette size={13} />
              <span>{isEn ? 'Draw / Annotate on top' : 'Retoucher / Annoter'}</span>
            </button>
            <button
              type="button"
              onClick={() => computerInputRef.current?.click()}
              className="inline-flex items-center gap-1 text-indigo-700 hover:text-indigo-900 font-bold"
            >
              <Laptop size={13} />
              <span>{isEn ? 'Replace from PC' : 'Changer (Ordinateur)'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsCameraModalOpen(true)}
              className="inline-flex items-center gap-1 text-purple-700 hover:text-purple-900 font-bold"
            >
              <Camera size={13} />
              <span>{isEn ? 'Retake photo' : 'Reprendre en photo'}</span>
            </button>
            <button
              type="button"
              onClick={onRemoveImage}
              className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-800 font-bold"
            >
              <Trash2 size={13} />
              <span>{isEn ? 'Remove' : 'Supprimer'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`w-full ${
            compact ? 'py-5' : 'py-7'
          } px-4 border-2 border-dashed border-teal-300 bg-white/85 rounded-2xl text-center space-y-2`}
        >
          <p className="text-xs font-bold text-teal-900">
            {isEn
              ? 'No drawing or photo attached yet.'
              : 'Aucun dessin ni photo joint pour le moment.'}
          </p>
          <p className="text-[11px] text-slate-600">
            {isEn
              ? 'Use one of the 3 options above: draw directly, upload from computer, or take a photo with your phone camera.'
              : 'Choisissez l’une des 3 options ci-dessus : dessiner directement, importer depuis votre ordinateur ou prendre une photo avec votre téléphone.'}
          </p>
        </div>
      )}

      <PhoneCameraCaptureModal
        isOpen={isCameraModalOpen}
        onClose={() => setIsCameraModalOpen(false)}
        onCaptureDataUrl={dataUrl => onAttachImage(dataUrl)}
        isEn={isEn}
      />
    </div>
  );
};

export default ArtworkDrawingOrPhotoPicker;
