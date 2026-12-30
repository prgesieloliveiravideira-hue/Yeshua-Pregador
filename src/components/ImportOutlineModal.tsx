import React, { useRef, useState } from 'react';
import {
  X,
  FileUp,
  FileText,
  BookOpen,
  Clock,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  ShieldCheck,
  Presentation,
  PenLine,
  ChevronRight,
  FileImage,
} from 'lucide-react';
import type { BibleVersion, OutlineImportAudit, Sermon, SupportingScripture } from '../types';
import { getSlideLayoutLabel, resolveImportCreationPolicy, resolveTopicSlide } from '../utils/slideUtils';
import { SlideCanvas } from './SlideCanvas';
import {
  extractOriginalDeckSlides,
  formatPdfBytes,
  LoadedPdfFile,
  postDualPdfCrossReference,
  readAndValidateOutlineMessageFile,
  readAndValidateSlidesDeckFile,
} from '../utils/dualPdfUpload';
import { buildSermonFromOriginalDeck } from '../utils/originalDeckBuilder';
import { auth } from '../firebase';
import { apiUrl } from '../utils/apiConfig';
import { uploadFileToFirebaseStorage } from '../utils/firebaseStorageSync';
import { useBackButtonHandler } from '../utils/backNavigationRegistry';

interface ImportOutlineModalProps {
  isOpen: boolean;
  defaultBibleVersion: BibleVersion;
  onClose: () => void;
  onImportComplete: (sermon: Sermon) => void;
  onImportAndOpenAiWizard?: (sermon: Sermon) => void;
}

interface PreviewExtraction {
  fileName: string;
  format: string;
  pageCount?: number;
  extractedCharacters: number;
  textExcerpt: string;
  detectedVerses: SupportingScripture[];
}

interface LoadedDocumentPayload {
  fileName: string;
  mimeType: string;
  size: number;
  bytes: Uint8Array;
  base64: string;
  detectedKind: 'pdf' | 'docx' | 'doc' | 'txt';
}

const ACCEPTED_EXTENSIONS = ['.pdf', '.docx', '.doc', '.txt', '.md'];
const MAX_FILE_BYTES = 250 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function detectClientDocumentKind(
  fileName: string,
  mimeType: string
): 'pdf' | 'docx' | 'doc' | 'txt' | null {
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith('.pdf') || mimeType === 'application/pdf') return 'pdf';
  if (
    lowerName.endsWith('.docx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (lowerName.endsWith('.doc') || mimeType === 'application/msword') return 'doc';
  if (lowerName.endsWith('.txt') || lowerName.endsWith('.md') || mimeType.startsWith('text/')) {
    return 'txt';
  }
  return null;
}

function resolveDesktopMimeType(
  rawMimeType: string,
  kind: 'pdf' | 'docx' | 'doc' | 'txt'
): string {
  // Desktop browsers on Windows frequently report empty string "" or "application/octet-stream" for Word files
  if (rawMimeType && rawMimeType !== 'application/octet-stream') {
    return rawMimeType;
  }
  switch (kind) {
    case 'pdf':
      return 'application/pdf';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'doc':
      return 'application/msword';
    default:
      return 'text/plain;charset=utf-8';
  }
}

function buildDesktopFormData(
  doc: LoadedDocumentPayload,
  extraFields: Record<string, string>
): FormData {
  const formData = new FormData();
  // Create an in-memory Blob copy from Uint8Array so desktop Windows/Word/OneDrive file locks
  // never trigger ERR_UPLOAD_FILE_CHANGED during fetch streaming, and include explicit UTF-8 filename.
  const copyBytes = new Uint8Array(doc.bytes.byteLength);
  copyBytes.set(doc.bytes);
  const fileBlob = new Blob([copyBytes.buffer], { type: doc.mimeType });
  formData.append('file', fileBlob, doc.fileName);
  formData.append('fileName', doc.fileName);
  formData.append('mimeType', doc.mimeType);
  for (const [key, value] of Object.entries(extraFields)) {
    formData.append(key, value);
  }
  return formData;
}

function validateClientFileSignature(
  bytes: Uint8Array,
  kind: 'pdf' | 'docx' | 'doc' | 'txt'
): string | null {
  if (bytes.length === 0) {
    return 'O arquivo selecionado está vazio (0 bytes).';
  }

  const headSlice = bytes.subarray(0, Math.min(1024, bytes.length));
  const headAscii = new TextDecoder('latin1').decode(headSlice);
  const isPdf = headAscii.includes('%PDF-');
  const isZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isOle2 =
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;
  const trimmedHead = headAscii.replace(/^\uFEFF/, '').trimStart();
  const isRtf = trimmedHead.startsWith('{\\rtf');
  const isHtmlOrXml = /^<(?:!doctype|html|xml|\?xml)/i.test(trimmedHead);

  if (kind === 'pdf' && !isPdf) {
    return 'O arquivo PDF selecionado parece inválido ou corrompido (assinatura %PDF- ausente).';
  }

  if (kind === 'docx' && !isZip && !isOle2 && !isRtf && !isHtmlOrXml) {
    return 'O arquivo Word (.docx) não possui uma estrutura de documento válida.';
  }

  return null;
}

async function parseSafeJsonResponse<T>(
  res: Response
): Promise<{ ok: boolean; status: number; data: T | null; rawText: string }> {
  const rawText = await res.text();
  let parsed: T | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as T;
    } catch {
      parsed = null;
    }
  }
  return { ok: res.ok, status: res.status, data: parsed, rawText };
}

async function postOutlineDesktopAware<T>(
  url: string,
  doc: LoadedDocumentPayload,
  extraFields: Record<string, string>
): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
  rawText: string;
  transportUsed: 'formdata' | 'json';
}> {
  // 1) Explicit FormData transport (primary path for desktop & tablet browsers)
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    try {
      const formData = buildDesktopFormData(doc, extraFields);
      const blobField = formData.get('file');
      console.log(`[IDE APP][ImportOutlineModal] Enviando FormData -> ${url} (tentativa ${attempt + 1}):`, {
        fileName: doc.fileName,
        mimeType: doc.mimeType,
        blobSize: blobField instanceof Blob ? blobField.size : null,
        blobType: blobField instanceof Blob ? blobField.type : null,
        extraFields,
      });

      const res = await fetch(apiUrl(url), {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
        },
        body: formData,
      });

      const parsed = await parseSafeJsonResponse<T>(res);
      console.log(`[IDE APP][ImportOutlineModal] Resposta FormData <- ${url}:`, {
        status: parsed.status,
        ok: parsed.ok,
        contentType: res.headers.get('content-type'),
        hasJson: parsed.data !== null,
        rawPreview: parsed.data ? undefined : parsed.rawText.slice(0, 200),
      });

      const isProxyOrTransientFailure =
        !parsed.data && (res.status === 502 || res.status === 503 || res.status === 504 || res.status === 415);

      if (parsed.data || (!isProxyOrTransientFailure && res.status < 500)) {
        return { ...parsed, transportUsed: 'formdata' };
      }
    } catch (err) {
      console.warn(`[IDE APP][ImportOutlineModal] Falha no envio FormData (tentativa ${attempt + 1}):`, {
        url,
        errorName: err instanceof Error ? err.name : typeof err,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // 2) Resilient JSON base64 fallback if desktop iframe/proxy rejected multipart/form-data
  console.warn(`[IDE APP][ImportOutlineModal] Ativando fallback JSON base64 para ${url}`);
  const res = await fetch(apiUrl(url), {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      fileBase64: doc.base64,
      ...extraFields,
    }),
  });
  const parsed = await parseSafeJsonResponse<T>(res);
  console.log(`[IDE APP][ImportOutlineModal] Resposta JSON fallback <- ${url}:`, {
    status: parsed.status,
    ok: parsed.ok,
    hasJson: parsed.data !== null,
  });
  return { ...parsed, transportUsed: 'json' };
}

export const ImportOutlineModal: React.FC<ImportOutlineModalProps> = ({
  isOpen,
  defaultBibleVersion,
  onClose,
  onImportComplete,
  onImportAndOpenAiWizard,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [importMode, setImportMode] = useState<'direct-pptx' | 'single' | 'dual-pdf'>('single');
  const [loadedDocument, setLoadedDocument] = useState<LoadedDocumentPayload | null>(null);
  const [directDeckFile, setDirectDeckFile] = useState<LoadedPdfFile | null>(null);
  const [directDeckTitle, setDirectDeckTitle] = useState('');
  const [slidesPdf, setSlidesPdf] = useState<LoadedPdfFile | null>(null);
  const [messagePdf, setMessagePdf] = useState<LoadedPdfFile | null>(null);
  const [optionalInstruction, setOptionalInstruction] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [targetMinutes, setTargetMinutes] = useState(35);
  const [bibleVersion, setBibleVersion] = useState<BibleVersion>(defaultBibleVersion);
  const [fidelityMode, setFidelityMode] = useState<'integral' | 'pulpit'>('integral');
  const [creationPath, setCreationPath] = useState<'ai' | 'manual'>('ai');

  const [isPreviewing, setIsPreviewing] = useState(false);
  const [preview, setPreview] = useState<PreviewExtraction | null>(null);
  const [previewWarning, setPreviewWarning] = useState<string | null>(null);

  const [isImporting, setIsImporting] = useState(false);
  const [importProgressLabel, setImportProgressLabel] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [importedResult, setImportedResult] = useState<{
    sermon: Sermon;
    audit: OutlineImportAudit;
  } | null>(null);

  const resetModalState = () => {
    setLoadedDocument(null);
    setDirectDeckFile(null);
    setDirectDeckTitle('');
    setSlidesPdf(null);
    setMessagePdf(null);
    setOptionalInstruction('');
    setPreview(null);
    setPreviewWarning(null);
    setErrorMessage(null);
    setImportedResult(null);
    setIsPreviewing(false);
    setIsImporting(false);
    setImportProgressLabel('');
  };

  useBackButtonHandler(isOpen, () => {
    if (isImporting) return;
    if (importedResult) {
      setImportedResult(null);
      return;
    }
    resetModalState();
    onClose();
  });

  if (!isOpen) return null;

  const handleClose = () => {
    resetModalState();
    onClose();
  };

  const runServerPreview = async (doc: LoadedDocumentPayload, versionToCheck: BibleVersion) => {
    setIsPreviewing(true);
    setPreviewWarning(null);
    setErrorMessage(null);

    try {
      const result = await postOutlineDesktopAware<{
        ok?: boolean;
        transport?: 'formdata' | 'json';
        error?: string;
        fileName?: string;
        format?: string;
        pageCount?: number;
        extractedCharacters?: number;
        textExcerpt?: string;
        detectedVerses?: SupportingScripture[];
      }>('/api/outline/preview-extract', doc, {
        bibleVersion: versionToCheck,
      });

      if (!result.data) {
        setPreview(null);
        setPreviewWarning(
          `Arquivo validado localmente (${doc.fileName}). A prévia rápida retornou HTTP ${result.status}, mas você já pode clicar em "Estruturar Mensagem com IA".`
        );
        return;
      }

      if (!result.ok || !result.data.ok) {
        setPreview(null);
        setErrorMessage(result.data.error || 'Não foi possível ler o arquivo selecionado.');
        return;
      }

      setPreview({
        fileName: result.data.fileName || doc.fileName,
        format: result.data.format || doc.detectedKind,
        pageCount: result.data.pageCount,
        extractedCharacters: result.data.extractedCharacters || 0,
        textExcerpt: result.data.textExcerpt || '',
        detectedVerses: result.data.detectedVerses || [],
      });
    } catch (err) {
      console.error('[IDE APP][ImportOutlineModal] Erro ao executar prévia do arquivo:', err);
      setPreview(null);
      setPreviewWarning(
        `Arquivo ${doc.fileName} validado localmente e carregado em memória. A prévia rápida não pôde conectar agora, mas você pode clicar em "Estruturar Mensagem com IA" normalmente.`
      );
    } finally {
      setIsPreviewing(false);
    }
  };

  const inspectSelectedFile = async (
    file: File,
    versionToCheck: BibleVersion,
    source: 'input' | 'drop' = 'input'
  ) => {
    console.group(`[IDE APP][ImportOutlineModal] Upload File Inspection (${source})`);
    console.log('Raw File object:', file);
    console.log('File metadata:', {
      name: file.name,
      size: file.size,
      type: file.type || '(empty — fallback by extension will apply)',
      lastModified: file.lastModified,
      lastModifiedISO: file.lastModified ? new Date(file.lastModified).toISOString() : null,
      webkitRelativePath:
        (file as File & { webkitRelativePath?: string }).webkitRelativePath || '',
      isFileInstance: file instanceof File,
      isBlobInstance: file instanceof Blob,
    });
    console.log('Browser environment:', {
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      platform: typeof navigator !== 'undefined' ? navigator.platform : '',
      inIframe: typeof window !== 'undefined' ? window.self !== window.top : false,
      origin: typeof window !== 'undefined' ? window.location.origin : '',
    });

    const detectedKind = detectClientDocumentKind(file.name, file.type);
    const lowerName = file.name.toLowerCase();
    const hasAcceptedExt =
      ACCEPTED_EXTENSIONS.some((ext) => lowerName.endsWith(ext)) || detectedKind !== null;

    if (!hasAcceptedExt || !detectedKind) {
      console.warn('[IDE APP][ImportOutlineModal] Formato rejeitado:', {
        fileName: file.name,
        mimeType: file.type,
        detectedKind,
      });
      console.groupEnd();
      setErrorMessage(
        'Formato não aceito. Selecione um documento Word (.docx ou .doc), PDF (.pdf) ou texto (.txt).'
      );
      setLoadedDocument(null);
      setPreview(null);
      setPreviewWarning(null);
      return;
    }

    if (file.size === 0) {
      console.warn('[IDE APP][ImportOutlineModal] Arquivo com 0 bytes:', file.name);
      console.groupEnd();
      setErrorMessage('O arquivo selecionado está vazio (0 bytes).');
      setLoadedDocument(null);
      setPreview(null);
      setPreviewWarning(null);
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      console.warn('[IDE APP][ImportOutlineModal] Arquivo acima de 250 MB:', file.size);
      console.groupEnd();
      setErrorMessage('O arquivo selecionado ultrapassa o limite de 250 MB.');
      setLoadedDocument(null);
      setPreview(null);
      setPreviewWarning(null);
      return;
    }

    setErrorMessage(null);
    setPreviewWarning(null);
    setImportedResult(null);
    setIsPreviewing(true);

    let bytes: Uint8Array;
    try {
      const arrayBuffer = await file.arrayBuffer();
      bytes = new Uint8Array(arrayBuffer);
    } catch (readErr) {
      console.error('[IDE APP][ImportOutlineModal] Falha ao ler file.arrayBuffer():', {
        fileName: file.name,
        errorName: readErr instanceof Error ? readErr.name : typeof readErr,
        errorMessage: readErr instanceof Error ? readErr.message : String(readErr),
      });
      console.groupEnd();
      setIsPreviewing(false);
      setLoadedDocument(null);
      setPreview(null);
      setErrorMessage(
        'Não foi possível ler o arquivo no navegador. Se ele estiver aberto no Word ou em nuvem (OneDrive), salve uma cópia local e tente novamente.'
      );
      return;
    }

    const resolvedMimeType = resolveDesktopMimeType(file.type, detectedKind);
    console.log('ArrayBuffer & Magic Header check:', {
      byteLength: bytes.byteLength,
      first16Hex: Array.from(bytes.subarray(0, 16))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join(' '),
      first16Ascii: new TextDecoder('latin1')
        .decode(bytes.subarray(0, 16))
        .replace(/[^\x20-\x7E]/g, '.'),
      detectedKind,
      resolvedMimeType,
    });

    const signatureError = validateClientFileSignature(bytes, detectedKind);
    if (signatureError) {
      console.warn('[IDE APP][ImportOutlineModal] Assinatura inválida:', signatureError);
      console.groupEnd();
      setIsPreviewing(false);
      setLoadedDocument(null);
      setPreview(null);
      setErrorMessage(signatureError);
      return;
    }

    const docPayload: LoadedDocumentPayload = {
      fileName: file.name,
      mimeType: resolvedMimeType,
      size: file.size,
      bytes,
      base64: uint8ArrayToBase64(bytes),
      detectedKind,
    };

    console.log('LoadedDocumentPayload pronto para envio:', {
      fileName: docPayload.fileName,
      mimeType: docPayload.mimeType,
      size: docPayload.size,
      detectedKind: docPayload.detectedKind,
    });
    console.groupEnd();

    setLoadedDocument(docPayload);
    if (auth.currentUser) {
      void uploadFileToFirebaseStorage({
        uid: auth.currentUser.uid,
        file,
        category: 'documents',
      }).catch(() => {});
    }
    await runServerPreview(docPayload, versionToCheck);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void inspectSelectedFile(file, bibleVersion, 'input');
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void inspectSelectedFile(file, bibleVersion, 'drop');
    }
  };

  const handleBibleVersionChange = (nextVersion: BibleVersion) => {
    setBibleVersion(nextVersion);
    if (loadedDocument && !importedResult) {
      void runServerPreview(loadedDocument, nextVersion);
    }
  };

  const handleSelectDualPdf = async (file: File | undefined, slot: 'slides' | 'message') => {
    if (!file) return;
    setErrorMessage(null);
    try {
      const loaded =
        slot === 'slides'
          ? await readAndValidateSlidesDeckFile(file, 'Apresentação (PowerPoint ou PDF)')
          : await readAndValidateOutlineMessageFile(file, 'Esboço da Mensagem (Word ou PDF)');
      if (slot === 'slides') {
        setSlidesPdf(loaded);
      } else {
        setMessagePdf(loaded);
      }
      if (auth.currentUser) {
        void uploadFileToFirebaseStorage({
          uid: auth.currentUser.uid,
          file,
          category: 'documents',
        }).catch(() => {});
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Arquivo selecionado inválido.');
    }
  };

  const handleSelectDirectDeck = async (file: File | undefined) => {
    if (!file) return;
    setErrorMessage(null);
    try {
      const loaded = await readAndValidateSlidesDeckFile(
        file,
        'PowerPoint Pronto (.pptx ou .pdf)'
      );
      setDirectDeckFile(loaded);
      if (auth.currentUser) {
        void uploadFileToFirebaseStorage({
          uid: auth.currentUser.uid,
          file,
          category: 'documents',
        }).catch(() => {});
      }
      if (!directDeckTitle.trim()) {
        setDirectDeckTitle(
          loaded.fileName
            .replace(/\.(pptx|ppt|pdf)$/i, '')
            .replace(/[_-]+/g, ' ')
            .trim()
        );
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Arquivo PowerPoint selecionado inválido.');
    }
  };

  const creationPolicy = resolveImportCreationPolicy(importMode);

  const handleStructureDocument = async (chosenPath: 'ai' | 'manual' = creationPath) => {
    const effectivePath: 'ai' | 'manual' = creationPolicy.forcedCreationPath ?? chosenPath;
    if (importMode === 'direct-pptx') {
      if (!directDeckFile) {
        setErrorMessage('Selecione o arquivo PowerPoint (.pptx) ou PDF de slides pronto.');
        return;
      }
      setIsImporting(true);
      setImportProgressLabel('Lendo slides originais sem alterações...');
      setErrorMessage(null);
      try {
        const slides = await extractOriginalDeckSlides(directDeckFile, (label) =>
          setImportProgressLabel(label)
        );
        const builtSermon = buildSermonFromOriginalDeck({
          fileName: directDeckFile.fileName,
          fileKind:
            directDeckFile.fileKind === 'pptx' ||
            directDeckFile.fileName.toLowerCase().endsWith('.pptx')
              ? 'pptx'
              : 'pdf',
          slides,
          customTitle: directDeckTitle.trim(),
          bibleVersion,
          targetTotalMinutes: targetMinutes,
        });
        resetModalState();
        onClose();
        onImportComplete(builtSermon);
        return;
      } catch (err: unknown) {
        console.error('[IDE APP][ImportOutlineModal] Erro ao ler PowerPoint pronto:', err);
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Não foi possível preparar a apresentação PowerPoint enviada.'
        );
      } finally {
        setIsImporting(false);
        setImportProgressLabel('');
      }
      return;
    }

    if (importMode === 'dual-pdf') {
      if (!slidesPdf || !messagePdf) {
        setErrorMessage(
          'Anexe os dois arquivos: a Apresentação (PowerPoint .pptx ou PDF) e o Esboço da Mensagem (Word ou PDF).'
        );
        return;
      }
      setIsImporting(true);
      setImportProgressLabel('Cruzando apresentação e esboço...');
      setErrorMessage(null);
      try {
        const dualResult = await postDualPdfCrossReference({
          slidesPdf,
          messagePdf,
          targetMinutes,
          bibleVersion,
          fidelityMode,
          preserveOriginalVisual: true,
          optionalInstruction: optionalInstruction.trim(),
          onProgress: (label) => setImportProgressLabel(label),
        });
        const importedSermon = dualResult.sermon;
        resetModalState();
        onClose();
        onImportComplete(importedSermon);
        return;
      } catch (err: unknown) {
        console.error('[IDE APP][ImportOutlineModal] Erro ao cruzar apresentação e esboço:', err);
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Erro ao cruzar a apresentação com o esboço da mensagem.'
        );
      } finally {
        setIsImporting(false);
        setImportProgressLabel('');
      }
      return;
    }

    if (!loadedDocument) {
      setErrorMessage('Anexe primeiro um arquivo Word ou PDF com o esboço da mensagem.');
      return;
    }

    setIsImporting(true);
    setErrorMessage(null);

    try {
      const result = await postOutlineDesktopAware<{
        ok?: boolean;
        code?: string;
        creationPath?: 'ai' | 'manual';
        error?: string;
        sermon?: Sermon;
        audit?: OutlineImportAudit;
      }>('/api/outline/import', loadedDocument, {
        targetMinutes: String(targetMinutes),
        bibleVersion,
        fidelityMode,
        creationPath: effectivePath,
      });

      if (!result.data) {
        setErrorMessage(
          `O servidor respondeu com erro HTTP ${result.status} ao importar o esboço. Tente novamente.`
        );
        return;
      }

      if (!result.ok || !result.data.ok || !result.data.sermon) {
        setErrorMessage(
          result.data.error ||
            (effectivePath === 'manual'
              ? 'Não foi possível preparar o documento para edição manual.'
              : 'Não foi possível estruturar o documento enviado com a IA.')
        );
        return;
      }

      const importedSermon = result.data.sermon;

      if (effectivePath === 'ai' && onImportAndOpenAiWizard) {
        resetModalState();
        onClose();
        onImportAndOpenAiWizard(importedSermon);
        return;
      }

      if (effectivePath === 'manual') {
        resetModalState();
        onClose();
        onImportComplete(importedSermon);
        return;
      }

      setImportedResult({
        sermon: importedSermon,
        audit: result.data.audit || importedSermon.importAudit!,
      });
    } catch (err) {
      console.error('[IDE APP][ImportOutlineModal] Erro ao importar documento:', err);
      setErrorMessage('Erro de conexão ao processar o esboço. Tente novamente.');
    } finally {
      setIsImporting(false);
    }
  };

  const handleConfirmSave = () => {
    if (!importedResult) return;
    onImportComplete(importedResult.sermon);
    resetModalState();
    onClose();
  };

  const handleOpenAuditInAiWizard = () => {
    if (!importedResult) return;
    const sermon = importedResult.sermon;
    resetModalState();
    onClose();
    if (onImportAndOpenAiWizard) {
      onImportAndOpenAiWizard(sermon);
    } else {
      onImportComplete(sermon);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-outline-title"
    >
      <div
        className={`flex w-full ${
          importedResult ? 'max-w-3xl' : 'max-w-2xl'
        } max-h-[90vh] flex-col rounded-2xl border border-amber-500/30 bg-[#0C101A] shadow-2xl overflow-hidden text-slate-100`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4 bg-[#0E131F] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-slate-950 font-bold">
              <FileUp className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="import-outline-title"
                className="font-display text-sm sm:text-base font-bold text-white leading-snug"
              >
                {importMode === 'direct-pptx'
                  ? 'Subir PowerPoint Pronto (Sem IA)'
                  : importMode === 'dual-pdf'
                  ? 'Cruzar PowerPoint / PDF + Word'
                  : 'Importar Esboço Word ou PDF'}
              </h2>
              <p className="text-xs text-slate-400 leading-snug">
                {importMode === 'direct-pptx'
                  ? 'Mantém seus slides 100% fiéis ao original para escrever notas e adicionar passagens bíblicas'
                  : importMode === 'dual-pdf'
                  ? 'Alinha o esboço do Word aos slides do seu PowerPoint mantendo 100% dos slides originais e versículos'
                  : 'Estrutura fiel à mensagem original preservando 100% dos versículos bíblicos'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar janela de importação"
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-200 leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {!importedResult ? (
            <>
              {/* Import Mode Switcher */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 rounded-xl bg-slate-900 p-1.5 border border-slate-800">
                <button
                  type="button"
                  data-testid="import-mode-single"
                  onClick={() => {
                    setImportMode('single');
                    setErrorMessage(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs transition-colors whitespace-nowrap ${
                    importMode === 'single'
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'text-slate-300 hover:text-white font-medium'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span>Documento Único (Word/PDF)</span>
                </button>
                <button
                  type="button"
                  data-testid="import-mode-direct-pptx"
                  onClick={() => {
                    setImportMode('direct-pptx');
                    setCreationPath('manual');
                    setErrorMessage(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs transition-colors whitespace-nowrap ${
                    importMode === 'direct-pptx'
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'text-slate-300 hover:text-white font-medium'
                  }`}
                >
                  <Presentation className="w-3.5 h-3.5 shrink-0" />
                  <span>PowerPoint Pronto (Sem IA)</span>
                </button>
                <button
                  type="button"
                  data-testid="import-mode-dual-pdf"
                  onClick={() => {
                    setImportMode('dual-pdf');
                    setCreationPath('manual');
                    setErrorMessage(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs transition-colors whitespace-nowrap ${
                    importMode === 'dual-pdf'
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'text-slate-300 hover:text-white font-medium'
                  }`}
                >
                  <FileImage className="w-3.5 h-3.5 shrink-0" />
                  <span>PowerPoint + Word</span>
                </button>
              </div>

              {importMode === 'direct-pptx' ? (
                <div className="space-y-3" data-testid="import-direct-pptx-panel">
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100 leading-relaxed">
                    <strong className="text-white">Direto para o Editor (sem IA):</strong> suba sua apresentação pronta em <strong className="text-white">PowerPoint (.pptx)</strong> ou <strong className="text-white">PDF de slides (.pdf)</strong>. Cada slide fica <strong className="text-white">100% fiel ao original</strong> sem nenhuma alteração visual, pronto para você escrever suas notas e adicionar passagens bíblicas.
                  </div>

                  <label
                    data-testid="import-direct-pptx-dropzone"
                    className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-5 text-center cursor-pointer transition-colors ${
                      directDeckFile
                        ? 'border-emerald-500/50 bg-emerald-500/10'
                        : 'border-slate-700 bg-slate-900/50 hover:border-amber-500/50'
                    }`}
                  >
                    <Presentation
                      className={`w-8 h-8 mb-2 ${
                        directDeckFile ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    />
                    {directDeckFile ? (
                      <>
                        <span className="text-sm font-bold text-white break-all">
                          {directDeckFile.fileName}
                        </span>
                        <span className="text-xs font-mono text-emerald-300 tabular-nums mt-1">
                          {formatPdfBytes(directDeckFile.size)} · pronto para abrir sem IA
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="text-sm font-semibold text-white">
                          Selecionar PowerPoint (.pptx) ou PDF de Slides
                        </span>
                        <span className="text-xs text-slate-400 mt-1">
                          Mantém 100% dos slides originais sem modificar textos ou imagens (até 250 MB)
                        </span>
                      </>
                    )}
                    <input
                      type="file"
                      accept=".pptx,.pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/pdf"
                      data-testid="import-direct-pptx-input"
                      className="sr-only"
                      onChange={(e) => {
                        void handleSelectDirectDeck(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  <div>
                    <label
                      htmlFor="import-direct-pptx-title"
                      className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                    >
                      Título da Mensagem (opcional)
                    </label>
                    <input
                      id="import-direct-pptx-title"
                      type="text"
                      value={directDeckTitle}
                      onChange={(e) => setDirectDeckTitle(e.target.value)}
                      placeholder="Usa automaticamente o nome do arquivo se ficar em branco..."
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>
              ) : importMode === 'dual-pdf' ? (
                <div className="space-y-3" data-testid="import-dual-pdf-panel">
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-2.5 text-xs text-slate-300 leading-relaxed">
                    Anexe o <strong className="text-white">PowerPoint (.pptx) ou PDF de Slides</strong> e o{' '}
                    <strong className="text-white">Word (.docx/.doc) ou PDF da Mensagem</strong>. Cada slide é mantido <strong className="text-white">100% fiel ao anexo original</strong> na ordem exata, enquanto a IA alinha suas notas de púlpito e preserva 100% dos versículos do Word.
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label
                      data-testid="import-dual-slides-dropzone"
                      className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-4 text-center cursor-pointer transition-colors ${
                        slidesPdf
                          ? 'border-emerald-500/50 bg-emerald-500/10'
                          : 'border-slate-700 bg-slate-900/50 hover:border-amber-500/50'
                      }`}
                    >
                      <FileImage
                        className={`w-7 h-7 mb-1.5 ${
                          slidesPdf ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      />
                      <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-400">
                        1. PowerPoint ou PDF de Slides
                      </span>
                      {slidesPdf ? (
                        <>
                          <span className="mt-1 text-xs font-bold text-white break-all line-clamp-1">
                            {slidesPdf.fileName}
                          </span>
                          <span className="text-[11px] font-mono text-emerald-300 tabular-nums mt-0.5">
                            {formatPdfBytes(slidesPdf.size)} · validado
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="mt-1 text-xs font-semibold text-white">
                            Selecionar PowerPoint ou PDF
                          </span>
                          <span className="text-[11px] text-slate-400 mt-0.5">
                            Apresentação pronta (.pptx ou .pdf até 250 MB)
                          </span>
                        </>
                      )}
                      <input
                        type="file"
                        accept=".pptx,.pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/pdf"
                        data-testid="import-dual-slides-input"
                        className="sr-only"
                        onChange={(e) => {
                          void handleSelectDualPdf(e.target.files?.[0], 'slides');
                          e.target.value = '';
                        }}
                      />
                    </label>

                    <label
                      data-testid="import-dual-message-dropzone"
                      className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-4 text-center cursor-pointer transition-colors ${
                        messagePdf
                          ? 'border-emerald-500/50 bg-emerald-500/10'
                          : 'border-slate-700 bg-slate-900/50 hover:border-amber-500/50'
                      }`}
                    >
                      <FileText
                        className={`w-7 h-7 mb-1.5 ${
                          messagePdf ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      />
                      <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-400">
                        2. Word ou PDF da Mensagem
                      </span>
                      {messagePdf ? (
                        <>
                          <span className="mt-1 text-xs font-bold text-white break-all line-clamp-1">
                            {messagePdf.fileName}
                          </span>
                          <span className="text-[11px] font-mono text-emerald-300 tabular-nums mt-0.5">
                            {formatPdfBytes(messagePdf.size)} · validado
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="mt-1 text-xs font-semibold text-white">
                            Selecionar Word ou PDF
                          </span>
                          <span className="text-[11px] text-slate-400 mt-0.5">
                            Esboço completo (.docx, .doc, .pdf até 250 MB)
                          </span>
                        </>
                      )}
                      <input
                        type="file"
                        accept=".docx,.doc,.pdf,.txt,.md,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,application/pdf,text/plain"
                        data-testid="import-dual-message-input"
                        className="sr-only"
                        onChange={(e) => {
                          void handleSelectDualPdf(e.target.files?.[0], 'message');
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  <div>
                    <label
                      htmlFor="import-dual-instruction"
                      className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                    >
                      Orientação opcional para o cruzamento
                    </label>
                    <input
                      id="import-dual-instruction"
                      type="text"
                      value={optionalInstruction}
                      onChange={(e) => setOptionalInstruction(e.target.value)}
                      placeholder="Ex: Seguir a ordem exata dos slides e destacar frases em vermelho..."
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <>
                  {/* Upload Dropzone */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    className={`rounded-2xl border-2 border-dashed p-4 text-center transition-colors ${
                      isDragging
                        ? 'border-amber-400 bg-amber-500/10'
                        : loadedDocument
                        ? 'border-emerald-500/40 bg-emerald-500/5'
                        : 'border-slate-700 bg-slate-900/50 hover:border-amber-500/50'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.docx,.doc,.txt,.md"
                      onChange={handleFileChange}
                      className="sr-only"
                      data-testid="outline-file-input"
                    />

                    <div className="mx-auto flex max-w-md flex-col items-center gap-2">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 border border-slate-700 text-amber-400">
                        <FileText className="w-5 h-5" />
                      </div>

                      {loadedDocument ? (
                        <div className="space-y-0.5">
                          <p className="text-sm font-bold text-white break-all">
                            {loadedDocument.fileName}
                          </p>
                          <p className="text-xs font-mono text-slate-400 tabular-nums">
                            {formatBytes(loadedDocument.size)}
                            {preview?.pageCount ? ` · ${preview.pageCount} página(s)` : ''}
                            {preview
                              ? ` · ${preview.extractedCharacters.toLocaleString('pt-BR')} caracteres`
                              : ' · validado em memória'}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-0.5">
                          <p className="text-sm font-semibold text-white">
                            Arraste seu arquivo Word ou PDF aqui
                          </p>
                          <p className="text-xs text-slate-400">
                            Suporta .docx, .doc, .pdf e .txt (até 250 MB)
                          </p>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="mt-1 rounded-xl border border-slate-700 bg-slate-800 px-4 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 hover:text-white transition-colors whitespace-nowrap"
                      >
                        {loadedDocument ? 'Trocar Arquivo' : 'Selecionar Word ou PDF'}
                      </button>
                    </div>
                  </div>

                  {/* Instant Local Verification Summary */}
                  {isPreviewing && (
                    <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 text-xs text-slate-300">
                      <Loader2 className="w-4 h-4 animate-spin text-amber-400 shrink-0" />
                      <span>Lendo documento e identificando todos os versículos bíblicos...</span>
                    </div>
                  )}

                  {previewWarning && !isPreviewing && loadedDocument && (
                    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <span className="leading-relaxed">{previewWarning}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void runServerPreview(loadedDocument, bibleVersion)}
                        className="rounded-lg border border-amber-500/40 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/30 transition-colors whitespace-nowrap shrink-0"
                      >
                        Tentar Prévia
                      </button>
                    </div>
                  )}

                  {preview && !isPreviewing && (
                    <div
                      data-testid="outline-preview-summary"
                      className="rounded-xl border border-slate-800 bg-[#0F1420] p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span>Leitura prévia concluída</span>
                        </div>
                        <span className="font-mono text-xs text-amber-300 tabular-nums">
                          {preview.detectedVerses.length} referência(s) bíblica(s) identificada(s)
                        </span>
                      </div>

                      {preview.detectedVerses.length > 0 ? (
                        <div className="max-h-24 overflow-y-auto divide-y divide-slate-800/80 pr-1">
                          {preview.detectedVerses.map((v, i) => (
                            <div key={`${v.reference}-${i}`} className="py-1 text-xs">
                              <span className="font-semibold text-amber-300">{v.reference}</span>
                              <span className="text-slate-400"> — {v.text}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400">
                          {preview.format === 'pdf' && preview.extractedCharacters === 0
                            ? 'PDF em imagem detectado: a IA fará leitura visual completa de todas as páginas.'
                            : 'Nenhuma citação bíblica abreviada detectada na varredura inicial; a IA analisará todo o texto anexo.'}
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Creation Path Choice: IA vs Manual (only for single document import; PowerPoint + Word is manual deck upload) */}
              {creationPolicy.showAiCreationChoice && (
                <div className="space-y-2" data-testid="import-creation-path">
                  <span className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Caminho após importar o Word ou PDF
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      data-testid="import-path-ai"
                      onClick={() => setCreationPath('ai')}
                      className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                        creationPath === 'ai'
                          ? 'border-amber-400 bg-amber-500/15'
                          : 'border-slate-800 bg-slate-900/60 hover:border-amber-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-xs font-bold text-white">
                          <Sparkles
                            className={`w-4 h-4 ${
                              creationPath === 'ai' ? 'text-amber-400' : 'text-slate-400'
                            }`}
                          />
                          <span>Criar por IA</span>
                        </span>
                        {creationPath === 'ai' && (
                          <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-300 leading-relaxed">
                        Estrutura os tópicos e abre direto o assistente de Formato, Estilo e Apresentação por IA.
                      </p>
                    </button>

                    <button
                      type="button"
                      data-testid="import-path-manual"
                      onClick={() => setCreationPath('manual')}
                      className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                        creationPath === 'manual'
                          ? 'border-amber-400 bg-amber-500/15'
                          : 'border-slate-800 bg-slate-900/60 hover:border-amber-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-xs font-bold text-white">
                          <PenLine
                            className={`w-4 h-4 ${
                              creationPath === 'manual' ? 'text-amber-400' : 'text-slate-400'
                            }`}
                          />
                          <span>Edição Manual</span>
                        </span>
                        {creationPath === 'manual' && (
                          <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-300 leading-relaxed">
                        Extrai o texto e 100% dos versículos e abre direto no editor manual para você ajustar.
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {/* Structuring Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="import-target-minutes"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                  >
                    Duração Total no Púlpito
                  </label>
                  <div className="relative">
                    <Clock className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                    <select
                      id="import-target-minutes"
                      value={targetMinutes}
                      onChange={(e) => setTargetMinutes(parseInt(e.target.value, 10))}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                    >
                      <option value={20}>20 minutos (Devocional)</option>
                      <option value={30}>30 minutos (Padrão)</option>
                      <option value={35}>35 minutos (Recomendado)</option>
                      <option value={45}>45 minutos (Expositivo)</option>
                      <option value={60}>60 minutos (Conferência)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="import-bible-version"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
                  >
                    Versão Bíblica dos Textos
                  </label>
                  <div className="relative">
                    <BookOpen className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                    <select
                      id="import-bible-version"
                      value={bibleVersion}
                      onChange={(e) =>
                        handleBibleVersionChange(e.target.value as BibleVersion)
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                    >
                      <option value="NVI">NVI — Nova Versão Internacional</option>
                      <option value="ARA">ARA — Almeida Revista e Atualizada</option>
                      <option value="NVT">NVT — Nova Versão Transformadora</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Fidelity Mode Selector (not used when uploading ready PPTX without AI) */}
              {importMode !== 'direct-pptx' && (
                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Nível de Fidelidade ao Esboço
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 rounded-xl bg-slate-900 p-1.5 border border-slate-800">
                    <button
                      type="button"
                      onClick={() => setFidelityMode('integral')}
                      className={`rounded-lg px-3 py-2 text-center text-xs transition-colors whitespace-nowrap ${
                        fidelityMode === 'integral'
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      100% Original (sem tirar nem acrescentar)
                    </button>
                    <button
                      type="button"
                      onClick={() => setFidelityMode('pulpit')}
                      className={`rounded-lg px-3 py-2 text-center text-xs transition-colors whitespace-nowrap ${
                        fidelityMode === 'pulpit'
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Púlpito & Slides (leitura ao vivo)
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Post-AI Audit & Review */
            <div className="space-y-5" data-testid="outline-import-audit">
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs">
                  <p className="font-bold text-emerald-200 text-sm">
                    Esboço e slides PowerPoint modernos gerados pela IA
                  </p>
                  <p className="text-slate-300">
                    Arquivo: <strong className="text-white">{importedResult.audit.fileName}</strong>
                    {' · '}
                    <span className="tabular-nums font-semibold text-white">
                      {importedResult.sermon.topics.length} tópicos inteligentes
                    </span>
                    {' · '}
                    <span className="tabular-nums">
                      {importedResult.audit.totalBibleVersesPreserved}/
                      {importedResult.audit.totalBibleVersesDetected} versículos preservados
                    </span>
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#0F1420] p-4 space-y-2">
                <h3 className="font-display text-base font-bold text-white">
                  {importedResult.sermon.title}
                </h3>
                <p className="text-xs text-slate-300">{importedResult.sermon.theme}</p>
                <div className="text-xs font-mono text-amber-400 pt-1">
                  Passagem principal: {importedResult.sermon.mainPassage}
                </div>
              </div>

              {/* Preserved Verses List */}
              {importedResult.audit.verses.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-mono uppercase tracking-wider text-slate-400">
                    Versículos Bíblicos Garantidos na Mensagem ({importedResult.audit.verses.length})
                  </span>
                  <div className="max-h-32 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60 divide-y divide-slate-800/80 px-3.5">
                    {importedResult.audit.verses.map((v, idx) => (
                      <div key={`${v.reference}-${idx}`} className="py-2 text-xs">
                        <span className="font-bold text-amber-300">{v.reference}</span>
                        <span className="text-slate-400"> — {v.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Topics & Modern PowerPoint Slides Preview */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-mono uppercase tracking-wider text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Presentation className="w-3.5 h-3.5 text-amber-400" />
                    <span>
                      Tópicos & Slides PowerPoint ({importedResult.sermon.topics.length})
                    </span>
                  </span>
                  <span className="text-amber-300 normal-case">
                    Prontos para Púlpito e Telão
                  </span>
                </div>
                <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
                  {importedResult.sermon.topics.map((topic, idx) => {
                    const resolved = resolveTopicSlide(topic, idx, 'noir');
                    return (
                      <div
                        key={topic.id}
                        className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center text-xs"
                      >
                        <div className="sm:col-span-5">
                          <SlideCanvas
                            compact
                            respectSlideTheme
                            sermonTitle={importedResult.sermon.title}
                            mainPassage={importedResult.sermon.mainPassage}
                            topics={importedResult.sermon.topics}
                            currentTopicIndex={idx}
                            isBlackout={false}
                            slideTheme={resolved.theme}
                          />
                        </div>
                        <div className="sm:col-span-7 space-y-1.5 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] uppercase tracking-wider text-amber-400 font-bold">
                              {resolved.eyebrow || `TÓPICO ${idx + 1}`} · {getSlideLayoutLabel(resolved.layout)}
                            </span>
                            <span className="font-mono text-amber-300 shrink-0 tabular-nums">
                              {topic.targetMinutes} min
                            </span>
                          </div>
                          <p className="font-semibold text-white leading-snug">
                            {idx + 1}. {topic.title}
                          </p>
                          {resolved.keyPoints.length > 0 && (
                            <p className="text-[11px] text-slate-300 line-clamp-2">
                              {resolved.keyPoints.join(' · ')}
                            </p>
                          )}
                          {topic.scriptureReference && (
                            <div className="text-amber-400 font-medium text-[11px]">
                              {topic.scriptureReference}
                              {topic.supportingScriptures && topic.supportingScriptures.length > 0
                                ? ` + ${topic.supportingScriptures.map((s) => s.reference).join(', ')}`
                                : ''}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 border-t border-slate-800 bg-slate-900/60 px-6 py-4 shrink-0">
          {!importedResult ? (
            <>
              <button
                type="button"
                onClick={handleClose}
                className="w-full sm:w-auto rounded-xl px-4 py-2 text-xs font-medium text-slate-400 hover:text-white transition-colors"
              >
                Cancelar
              </button>

              <button
                type="button"
                data-testid="import-submit-btn"
                onClick={() => void handleStructureDocument(creationPath)}
                disabled={
                  importMode === 'direct-pptx'
                    ? !directDeckFile || isImporting
                    : importMode === 'dual-pdf'
                    ? !slidesPdf || !messagePdf || isImporting
                    : !loadedDocument || isImporting || isPreviewing
                }
                className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 px-6 py-2.5 text-xs font-bold text-slate-950 hover:brightness-110 disabled:bg-slate-800 disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-400 disabled:cursor-not-allowed transition-all shadow-md shadow-amber-500/20 whitespace-nowrap"
              >
                {isImporting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>
                      {importMode === 'direct-pptx'
                        ? importProgressLabel || 'Preparando slides originais...'
                        : importMode === 'dual-pdf'
                        ? importProgressLabel || 'Cruzando PowerPoint e Word...'
                        : creationPath === 'manual'
                        ? 'Preparando para Editor Manual...'
                        : 'Estruturando Tópicos & Slides IA...'}
                    </span>
                  </>
                ) : importMode === 'direct-pptx' ? (
                  <>
                    <Presentation className="w-4 h-4 shrink-0" />
                    <span>Subir PowerPoint e Abrir Editor</span>
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  </>
                ) : importMode === 'dual-pdf' ? (
                  <>
                    <PenLine className="w-4 h-4 shrink-0" />
                    <span>Cruzar PowerPoint + Word e Abrir Editor</span>
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  </>
                ) : creationPath === 'manual' ? (
                  <>
                    <PenLine className="w-4 h-4 shrink-0" />
                    <span>Importar e Abrir no Editor Manual</span>
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 shrink-0" />
                    <span>Importar e Criar Slides por IA</span>
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  </>
                )}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={resetModalState}
                className="w-full sm:w-auto rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition-colors"
              >
                Importar Outro Arquivo
              </button>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmSave}
                  className="flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 transition-colors whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                  <span>Abrir no Editor Manual</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenAuditInAiWizard}
                  className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 px-6 py-2.5 text-xs font-bold text-slate-950 hover:brightness-110 transition-all shadow-md shadow-amber-500/20 whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>Criar Slides por IA</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
