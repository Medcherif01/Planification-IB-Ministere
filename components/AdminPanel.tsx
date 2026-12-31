import React, { useState, useEffect, useRef } from 'react';
import {
  Users, Plus, Edit2, Trash2, Shield, BookOpen, CheckCircle,
  XCircle, Clock, Download, Upload, RefreshCw, Eye, EyeOff,
  AlertCircle, Loader2, ChevronDown, ChevronUp, X, Save,
  Bell, UserCheck, UserX, Database, FileText, FileSpreadsheet, Check, Award, Sparkles
} from 'lucide-react';
import {
  getGlobalSchoolLogo, setGlobalSchoolLogo,
  getGlobalIbLogo, setGlobalIbLogo, convertGoogleDriveUrl,
  autoGradeSubmissionAndSyncBooklet
} from '../services/studentBookletService';
import {
  listUsers, createTeacher, updateTeacher, deleteTeacher,
  listModificationRequests, updateRequestStatus,
  type AppUser, type ModificationRequest
} from '../services/authService';
import { ALL_UNIQUE_SUBJECTS, ALL_GRADES, isDPGrade } from '../constants';
import { ClassStudent, OnlineEvaluation, StudentSubmission, StudentSection } from '../types';
import {
  getEvaluations,
  getSubmissionsForEvaluation,
  deleteStudentSubmission,
  createOrUpdateEvaluation,
} from '../services/onlineEvaluationService';
import {
  fetchAllStudents,
  saveStudentsForGrade,
  removeStudentById,
  clearGradeStudents,
  parseBulkStudentText,
  normalizeStudentSection,
  sortStudentsBySectionAndName,
} from '../services/studentRosterService';
import {
  downloadCompleteExcelBackup,
  downloadCompleteCSVBackup,
  importAllDataFromExcel,
  importAllDataFromCSV
} from '../services/excelBackupService';
import { loadPlansFromDatabase, savePlansToDatabase } from '../services/databaseService';

// ─────────────────────────────────────────────────────────────────────────────

interface AdminPanelProps {
  onClose: () => void;
  onExportCSV?: () => void;
  onImportCSV?: (file: File) => void;
}

type AdminTab = 'users' | 'students' | 'copies' | 'requests' | 'data' | 'logos';

// ─────────────────────────────────────────────────────────────────────────────

const AdminPanel: React.FC<AdminPanelProps> = ({ onClose, onExportCSV, onImportCSV }) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('users');

  // ── Students by Class state ───────────────────────────────────────────────
  const [allClassStudents, setAllClassStudents] = useState<ClassStudent[]>([]);
  const [selectedStudentGrade, setSelectedStudentGrade] = useState<string>(ALL_GRADES[0] || 'PEI 1');
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentNumber, setNewStudentNumber] = useState('');
  const [newStudentSection, setNewStudentSection] = useState<StudentSection | ''>('');
  const [showBulkStudentBox, setShowBulkStudentBox] = useState(false);
  const [bulkStudentText, setBulkStudentText] = useState('');
  const [bulkStudentSection, setBulkStudentSection] = useState<StudentSection | ''>('');
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editStudentName, setEditStudentName] = useState('');
  const [editStudentNumber, setEditStudentNumber] = useState('');
  const [editStudentSection, setEditStudentSection] = useState<StudentSection | ''>('');
  const [studentSectionFilter, setStudentSectionFilter] = useState<'all' | 'filles' | 'garcons' | 'unassigned'>('all');
  const [groupStudentsBySection, setGroupStudentsBySection] = useState<boolean>(true);
  const [selectedStudentIds, setSelectedStudentIds] = useState<Record<string, boolean>>({});
  const [isBatchEditingMatricules, setIsBatchEditingMatricules] = useState(false);
  const [batchMatriculeDrafts, setBatchMatriculeDrafts] = useState<Record<string, { name: string; studentNumber: string; section: StudentSection | '' }>>({});
  const [matriculeUpdateNotice, setMatriculeUpdateNotice] = useState('');
  const [savingStudents, setSavingStudents] = useState(false);

  // ── Users state ───────────────────────────────────────────────────────────
  const [users, setUsers] = useState<AppUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);

  // ── New user form ──────────────────────────────────────────────────────────
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newSubjects, setNewSubjects] = useState<string[]>([]);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [savingUser, setSavingUser] = useState(false);
  const [userFormError, setUserFormError] = useState('');

  // ── Requests state ────────────────────────────────────────────────────────
  const [requests, setRequests] = useState<ModificationRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [requestFilter, setRequestFilter] = useState<string>('pending');

  // ── Admin Student Copies (Validation & Deletion) state ───────────────────
  const [adminEvaluations, setAdminEvaluations] = useState<OnlineEvaluation[]>([]);
  const [adminSubmissionsByEval, setAdminSubmissionsByEval] = useState<Record<string, StudentSubmission[]>>({});
  const [copiesLoading, setCopiesLoading] = useState(false);
  const [validatedCopyIds, setValidatedCopyIds] = useState<Record<string, boolean>>({});
  const [resetMatriculeCopyIds, setResetMatriculeCopyIds] = useState<Record<string, boolean>>({});
  const [deletingCopyId, setDeletingCopyId] = useState<string | null>(null);

  // ── Admin Subject-Wide Batch AI Grading (all units) state ────────────────
  const [batchSubject, setBatchSubject] = useState<string>('');
  const [batchGradeFilter, setBatchGradeFilter] = useState<string>('ALL');
  const [isAdminBatchGrading, setIsAdminBatchGrading] = useState(false);
  const [adminBatchProgress, setAdminBatchProgress] = useState<{
    current: number;
    total: number;
    currentEvalTitle: string;
    currentGrade: string;
    currentStudentName: string;
    succeeded: number;
    failed: number;
  } | null>(null);
  const [adminBatchSummary, setAdminBatchSummary] = useState<{
    subject: string;
    gradeLabel: string;
    evalCount: number;
    succeeded: number;
    failed: number;
    total: number;
    stopped: boolean;
    errors: string[];
  } | null>(null);
  const adminBatchCancelRef = useRef(false);

  // ── Import ref ────────────────────────────────────────────────────────────
  const importRef = useRef<HTMLInputElement>(null);

  // ── Global Logos state ────────────────────────────────────────────────────
  const [schoolLogoInput, setSchoolLogoInput] = useState(getGlobalSchoolLogo());
  const [ibLogoInput, setIbLogoInput] = useState(getGlobalIbLogo());
  const [logoSavedMsg, setLogoSavedMsg] = useState(false);

  const handleSaveLogos = () => {
    setGlobalSchoolLogo(schoolLogoInput.trim());
    setGlobalIbLogo(ibLogoInput.trim());
    setLogoSavedMsg(true);
    setTimeout(() => setLogoSavedMsg(false), 3000);
  };

  // ── Load users ────────────────────────────────────────────────────────────
  const loadUsers = async () => {
    setUsersLoading(true);
    setUsersError('');
    try {
      const data = await listUsers();
      setUsers(data);
    } catch (e: any) {
      setUsersError(e.message || 'Erreur chargement utilisateurs');
    } finally {
      setUsersLoading(false);
    }
  };

  const loadRequests = async () => {
    setRequestsLoading(true);
    try {
      const data = await listModificationRequests(requestFilter || undefined);
      setRequests(data);
    } catch (e: any) {
      console.error('Erreur chargement demandes:', e);
    } finally {
      setRequestsLoading(false);
    }
  };

  const loadStudents = async () => {
    setStudentsLoading(true);
    try {
      const data = await fetchAllStudents();
      setAllClassStudents(data);
    } catch (e: any) {
      console.error('Erreur chargement élèves:', e);
    } finally {
      setStudentsLoading(false);
    }
  };

  useEffect(() => { loadUsers(); loadStudents(); }, []);
  useEffect(() => { if (activeTab === 'requests') loadRequests(); }, [activeTab, requestFilter]);
  useEffect(() => { if (activeTab === 'students') loadStudents(); }, [activeTab]);
  useEffect(() => { if (activeTab === 'copies') loadAdminCopies(); }, [activeTab]);

  const loadAdminCopies = async () => {
    setCopiesLoading(true);
    try {
      const evals = await getEvaluations();
      setAdminEvaluations(evals);
      const map: Record<string, StudentSubmission[]> = {};
      await Promise.all(
        evals.map(async ev => {
          if (ev.id) {
            const subs = await getSubmissionsForEvaluation(ev.id);
            map[ev.id] = subs;
          }
        })
      );
      setAdminSubmissionsByEval(map);
      // Sélectionner automatiquement la première matière ayant des copies si aucune sélectionnée
      setBatchSubject(prev => {
        if (prev && evals.some(e => (e.subject || '').trim() === prev)) return prev;
        const firstWithSubs = evals.find(e => e.id && (map[e.id]?.length || 0) > 0 && e.subject);
        return firstWithSubs?.subject?.trim() || evals[0]?.subject?.trim() || '';
      });
    } catch (e) {
      console.error('Erreur chargement copies admin:', e);
    } finally {
      setCopiesLoading(false);
    }
  };

  const handleAdminBatchGradeSubject = async (mode: 'ungraded' | 'all') => {
    if (!batchSubject || isAdminBatchGrading) return;

    const matchingEvals = adminEvaluations.filter(ev => {
      const sameSubject = (ev.subject || '').trim().toLowerCase() === batchSubject.trim().toLowerCase();
      const sameGrade = batchGradeFilter === 'ALL' || (ev.grade || '').trim() === batchGradeFilter;
      return sameSubject && sameGrade && Boolean(ev.id);
    });

    const queue: { ev: OnlineEvaluation; sub: StudentSubmission }[] = [];
    matchingEvals.forEach(ev => {
      const subs = adminSubmissionsByEval[ev.id!] || [];
      subs.forEach(sub => {
        if (mode === 'all' || sub.status !== 'graded') {
          queue.push({ ev, sub });
        }
      });
    });

    if (queue.length === 0) {
      alert(
        mode === 'ungraded'
          ? `Toutes les copies de « ${batchSubject} » sont déjà corrigées ! Utilisez « Recorriger tout » pour tout relancer.`
          : `Aucune copie trouvée pour « ${batchSubject} ».`
      );
      return;
    }

    adminBatchCancelRef.current = false;
    setIsAdminBatchGrading(true);
    setAdminBatchSummary(null);

    let succeeded = 0;
    let failed = 0;
    const errors: string[] = [];

    for (let i = 0; i < queue.length; i++) {
      if (adminBatchCancelRef.current) break;

      const { ev, sub } = queue[i];
      const studentLabel = sub.studentName || sub.studentNumber || `Élève ${i + 1}`;
      setAdminBatchProgress({
        current: i + 1,
        total: queue.length,
        currentEvalTitle: ev.unitTitle || ev.title || batchSubject,
        currentGrade: ev.grade || '',
        currentStudentName: studentLabel,
        succeeded,
        failed,
      });

      try {
        const graded = await autoGradeSubmissionAndSyncBooklet(
          ev,
          sub,
          ev.teacherName || 'Administrateur (IA)'
        );

        if (ev.id) {
          setAdminSubmissionsByEval(prev => ({
            ...prev,
            [ev.id!]: (prev[ev.id!] || []).map(item => (item.id === graded.id ? graded : item)),
          }));
        }
        succeeded++;
      } catch (err: any) {
        failed++;
        errors.push(`${ev.grade || ''} · ${ev.unitTitle || ev.title} · ${studentLabel} : ${err?.message || 'Erreur'}`);
      }

      setAdminBatchProgress({
        current: i + 1,
        total: queue.length,
        currentEvalTitle: ev.unitTitle || ev.title || batchSubject,
        currentGrade: ev.grade || '',
        currentStudentName: studentLabel,
        succeeded,
        failed,
      });

      if (i < queue.length - 1 && !adminBatchCancelRef.current) {
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    }

    const stopped = adminBatchCancelRef.current;
    setIsAdminBatchGrading(false);
    setAdminBatchProgress(null);
    setAdminBatchSummary({
      subject: batchSubject,
      gradeLabel: batchGradeFilter === 'ALL' ? 'Toutes les classes' : batchGradeFilter,
      evalCount: matchingEvals.length,
      succeeded,
      failed,
      total: queue.length,
      stopped,
      errors,
    });
  };

  const handleAdminDeleteCopy = async (ev: OnlineEvaluation, sub: StudentSubmission) => {
    if (!validatedCopyIds[sub.id]) return;
    setDeletingCopyId(sub.id);
    try {
      await deleteStudentSubmission(sub.id, ev.accessCode || sub.accessCode, sub.studentNumber, ev.id);
      if (ev.studentAccessCodes) {
        const normMat = (v: any) => String(v || '').trim().toUpperCase().replace(/[\s\-_]/g, '');
        const cleanNum = normMat(sub.studentNumber);
        const updatedCodes = ev.studentAccessCodes.map(sc => {
          const scNum = normMat(sc.studentNumber);
          if (sc.submissionId === sub.id || (cleanNum && scNum === cleanNum)) {
            return {
              ...sc,
              isUsed: false,
              usedAt: undefined,
              submissionId: undefined,
              allowedRetake: true,
            };
          }
          return sc;
        });
        await createOrUpdateEvaluation({ ...ev, studentAccessCodes: updatedCodes });
      }
      await loadAdminCopies();
    } catch (err: any) {
      alert(`Erreur lors de la suppression : ${err.message || 'Impossible de supprimer la copie'}`);
    } finally {
      setDeletingCopyId(null);
    }
  };

  const studentsForCurrentGrade = allClassStudents.filter(
    s => s.grade === selectedStudentGrade
  );

  const fillesCount = studentsForCurrentGrade.filter(s => normalizeStudentSection(s.section) === 'filles').length;
  const garconsCount = studentsForCurrentGrade.filter(s => normalizeStudentSection(s.section) === 'garcons').length;
  const unassignedCount = studentsForCurrentGrade.length - fillesCount - garconsCount;
  const hasAnySectionInGrade = fillesCount > 0 || garconsCount > 0;

  const filteredStudentsForCurrentGrade = sortStudentsBySectionAndName(
    studentsForCurrentGrade.filter(s => {
      const sec = normalizeStudentSection(s.section);
      if (studentSectionFilter === 'filles') return sec === 'filles';
      if (studentSectionFilter === 'garcons') return sec === 'garcons';
      if (studentSectionFilter === 'unassigned') return sec === '';
      return true;
    })
  );

  const selectedIdsList = studentsForCurrentGrade
    .filter(s => selectedStudentIds[s.id])
    .map(s => s.id);

  const handleAddSingleStudent = async () => {
    if (!newStudentName.trim()) return;
    setSavingStudents(true);
    try {
      await saveStudentsForGrade(
        [{
          name: newStudentName.trim(),
          studentNumber: newStudentNumber.trim(),
          grade: selectedStudentGrade,
          section: newStudentSection,
        }],
        selectedStudentGrade,
        false
      );
      setNewStudentName('');
      setNewStudentNumber('');
      await loadStudents();
    } finally {
      setSavingStudents(false);
    }
  };

  const handleBulkImportStudents = async () => {
    if (!bulkStudentText.trim()) return;
    setSavingStudents(true);
    try {
      const parsed = parseBulkStudentText(
        bulkStudentText,
        selectedStudentGrade,
        studentsForCurrentGrade.length + 1,
        bulkStudentSection
      );
      if (parsed.length === 0) return;
      await saveStudentsForGrade(parsed, selectedStudentGrade, false);
      setBulkStudentText('');
      setShowBulkStudentBox(false);
      await loadStudents();
      if (bulkStudentSection) {
        const secLabel = bulkStudentSection === 'filles' ? 'Section Filles' : 'Section Garçons';
        setMatriculeUpdateNotice(`✅ ${parsed.length} élève(s) ajouté(s) dans ${selectedStudentGrade} (${secLabel}).`);
        setTimeout(() => setMatriculeUpdateNotice(''), 5000);
      }
    } finally {
      setSavingStudents(false);
    }
  };

  const handleQuickUpdateStudentSection = async (stu: ClassStudent, section: StudentSection | '') => {
    setSavingStudents(true);
    try {
      await saveStudentsForGrade(
        [{
          id: stu.id,
          name: stu.name,
          studentNumber: stu.studentNumber,
          grade: selectedStudentGrade,
          section,
        }],
        selectedStudentGrade,
        false
      );
      await loadStudents();
    } finally {
      setSavingStudents(false);
    }
  };

  const handleBatchAssignSection = async (targetSection: StudentSection | '') => {
    if (selectedIdsList.length === 0) return;
    setSavingStudents(true);
    try {
      const toUpdate = studentsForCurrentGrade
        .filter(s => selectedStudentIds[s.id])
        .map(s => ({
          id: s.id,
          name: s.name,
          studentNumber: s.studentNumber,
          grade: selectedStudentGrade,
          section: targetSection,
        }));
      await saveStudentsForGrade(toUpdate, selectedStudentGrade, false);
      setSelectedStudentIds({});
      await loadStudents();
      const label =
        targetSection === 'filles'
          ? 'Section Filles'
          : targetSection === 'garcons'
          ? 'Section Garçons'
          : 'Non assignée';
      setMatriculeUpdateNotice(`✅ ${toUpdate.length} élève(s) affecté(s) à : ${label} (synchronisé avec les évaluations et les livrets).`);
      setTimeout(() => setMatriculeUpdateNotice(''), 5000);
    } finally {
      setSavingStudents(false);
    }
  };

  const handleSaveStudentEdit = async (stuId: string) => {
    if (!editStudentName.trim()) return;
    setSavingStudents(true);
    try {
      await saveStudentsForGrade(
        [{
          id: stuId,
          name: editStudentName.trim(),
          studentNumber: editStudentNumber.trim().toUpperCase(),
          grade: selectedStudentGrade,
          section: editStudentSection,
        }],
        selectedStudentGrade,
        false
      );
      setEditingStudentId(null);
      await loadStudents();
      setMatriculeUpdateNotice('✅ Élève mis à jour : le nouveau matricule et la section ont été synchronisés partout (classe, évaluations, copies et livrets).');
      setTimeout(() => setMatriculeUpdateNotice(''), 5000);
    } finally {
      setSavingStudents(false);
    }
  };

  const handleStartBatchEditMatricules = () => {
    const drafts: Record<string, { name: string; studentNumber: string; section: StudentSection | '' }> = {};
    studentsForCurrentGrade.forEach(s => {
      drafts[s.id] = {
        name: s.name,
        studentNumber: s.studentNumber || '',
        section: normalizeStudentSection(s.section),
      };
    });
    setBatchMatriculeDrafts(drafts);
    setEditingStudentId(null);
    setIsBatchEditingMatricules(true);
  };

  const handleSaveBatchMatricules = async () => {
    setSavingStudents(true);
    try {
      const updatedList = studentsForCurrentGrade.map(stu => {
        const draft = batchMatriculeDrafts[stu.id];
        return {
          ...stu,
          name: (draft?.name || stu.name).trim(),
          studentNumber: (draft?.studentNumber || stu.studentNumber || '').trim().toUpperCase(),
          section: draft ? draft.section : normalizeStudentSection(stu.section),
          grade: selectedStudentGrade,
        };
      });
      await saveStudentsForGrade(updatedList, selectedStudentGrade, false);
      setIsBatchEditingMatricules(false);
      setBatchMatriculeDrafts({});
      await loadStudents();
      setMatriculeUpdateNotice('✅ Tous les matricules et sections modifiés ont été synchronisés dans la classe, les évaluations, les copies et les livrets.');
      setTimeout(() => setMatriculeUpdateNotice(''), 6000);
    } finally {
      setSavingStudents(false);
    }
  };

  const handleDeleteStudent = async (stu: ClassStudent) => {
    if (!window.confirm(`Supprimer l'élève "${stu.name}" de la classe ${stu.grade} ?`)) return;
    await removeStudentById(stu.id);
    await loadStudents();
  };

  const handleClearClass = async () => {
    if (!window.confirm(`Voulez-vous vider toute la liste des élèves de la classe ${selectedStudentGrade} ?`)) return;
    await clearGradeStudents(selectedStudentGrade);
    await loadStudents();
  };

  // ── Create teacher ────────────────────────────────────────────────────────
  const handleCreateTeacher = async () => {
    if (!newUsername.trim() || !newPassword.trim() || !newDisplayName.trim()) {
      setUserFormError('Tous les champs sont obligatoires');
      return;
    }
    setSavingUser(true);
    setUserFormError('');
    try {
      await createTeacher({
        username: newUsername.trim(),
        password: newPassword.trim(),
        displayName: newDisplayName.trim(),
        subjects: newSubjects,
      });
      setNewUsername(''); setNewPassword(''); setNewDisplayName(''); setNewSubjects([]);
      setShowAddForm(false);
      await loadUsers();
    } catch (e: any) {
      setUserFormError(e.message || 'Erreur création');
    } finally {
      setSavingUser(false);
    }
  };

  // ── Update teacher ────────────────────────────────────────────────────────
  const handleUpdateTeacher = async () => {
    if (!editingUser) return;
    setSavingUser(true);
    setUserFormError('');
    try {
      const updateData: Parameters<typeof updateTeacher>[1] = {
        displayName: newDisplayName,
        subjects: newSubjects,
        isActive: true,
      };
      if (newPassword.trim()) updateData.password = newPassword.trim();
      if (newUsername.trim() !== editingUser.username) updateData.username = newUsername.trim();
      await updateTeacher(editingUser.id, updateData);
      setEditingUser(null);
      setNewUsername(''); setNewPassword(''); setNewDisplayName(''); setNewSubjects([]);
      await loadUsers();
    } catch (e: any) {
      setUserFormError(e.message || 'Erreur modification');
    } finally {
      setSavingUser(false);
    }
  };

  const startEditUser = (user: AppUser) => {
    setEditingUser(user);
    setNewUsername(user.username);
    setNewDisplayName(user.displayName);
    setNewPassword('');
    setNewSubjects(user.subjects || []);
    setUserFormError('');
    setShowAddForm(false);
  };

  const cancelUserForm = () => {
    setEditingUser(null);
    setShowAddForm(false);
    setNewUsername(''); setNewPassword(''); setNewDisplayName(''); setNewSubjects([]);
    setUserFormError('');
  };

  // ── Delete teacher ────────────────────────────────────────────────────────
  const handleDeleteTeacher = async (user: AppUser) => {
    if (!window.confirm(`Supprimer l'enseignant "${user.displayName}" ?\n\nCette action est irréversible.`)) return;
    try {
      await deleteTeacher(user.id);
      await loadUsers();
    } catch (e: any) {
      alert('Erreur : ' + e.message);
    }
  };

  // ── Toggle subject selection ───────────────────────────────────────────────
  const toggleSubject = (subject: string) => {
    setNewSubjects(prev =>
      prev.includes(subject)
        ? prev.filter(s => s !== subject)
        : [...prev, subject]
    );
  };

  // ── Handle request action (Approve = confirm / Reject = revert) ───────────
  const handleRequestAction = async (id: string, action: 'approved' | 'rejected', note?: string) => {
    try {
      const targetReq = requests.find(r => r.id === id);
      if (targetReq && targetReq.subject && targetReq.grade) {
        const existingPlans = await loadPlansFromDatabase(targetReq.subject, targetReq.grade);

        if (action === 'approved') {
          // L'administrateur accepte : on s'assure que le changement est bien appliqué
          if (targetReq.requestType === 'deletion') {
            const filtered = existingPlans.filter(
              p => p.id !== targetReq.unitId && (!targetReq.previousPlan?.id || p.id !== targetReq.previousPlan.id)
            );
            await savePlansToDatabase(targetReq.subject, targetReq.grade, filtered);
          } else if (targetReq.newPlan) {
            const exists = existingPlans.some(
              p => p.id === targetReq.unitId || p.id === targetReq.newPlan.id
            );
            const updated = exists
              ? existingPlans.map(p =>
                  p.id === targetReq.unitId || p.id === targetReq.newPlan.id ? targetReq.newPlan : p
                )
              : [...existingPlans, targetReq.newPlan];
            await savePlansToDatabase(targetReq.subject, targetReq.grade, updated);
          }
          window.dispatchEvent(new CustomEvent('planifications_updated'));
        } else if (action === 'rejected') {
          // L'administrateur refuse : on annule la modification de l'enseignant et on restaure l'état précédent
          if (targetReq.requestType === 'creation') {
            // Annuler un ajout = supprimer l'unité ajoutée
            const filtered = existingPlans.filter(
              p =>
                p.id !== targetReq.unitId &&
                (!targetReq.newPlan?.id || p.id !== targetReq.newPlan.id)
            );
            await savePlansToDatabase(targetReq.subject, targetReq.grade, filtered);
          } else if (targetReq.requestType === 'modification' && targetReq.previousPlan) {
            // Annuler une modification = restaurer l'ancienne version de l'unité
            const found = existingPlans.some(
              p => p.id === targetReq.unitId || p.id === targetReq.previousPlan.id
            );
            const restored = found
              ? existingPlans.map(p =>
                  p.id === targetReq.unitId || p.id === targetReq.previousPlan.id
                    ? targetReq.previousPlan
                    : p
                )
              : [...existingPlans, targetReq.previousPlan];
            await savePlansToDatabase(targetReq.subject, targetReq.grade, restored);
          } else if (targetReq.requestType === 'deletion' && targetReq.previousPlan) {
            // Annuler une suppression = réinsérer l'unité supprimée
            const alreadyThere = existingPlans.some(
              p => p.id === targetReq.unitId || p.id === targetReq.previousPlan.id
            );
            const restored = alreadyThere
              ? existingPlans.map(p =>
                  p.id === targetReq.unitId || p.id === targetReq.previousPlan.id
                    ? targetReq.previousPlan
                    : p
                )
              : [...existingPlans, targetReq.previousPlan];
            await savePlansToDatabase(targetReq.subject, targetReq.grade, restored);
          }
          window.dispatchEvent(new CustomEvent('planifications_updated'));
        }
      }

      await updateRequestStatus(id, action, note);
      await loadRequests();
    } catch (e: any) {
      alert('Erreur : ' + e.message);
    }
  };

  // ── Import state ───────────────────────────────────────────────────────────
  const [importStatus, setImportStatus] = useState<'' | 'loading' | 'success' | 'error'>('');
  const [importMessage, setImportMessage] = useState('');
  const [importProgress, setImportProgress] = useState<{ step: string; percent: number } | null>(null);
  const [importStats, setImportStats] = useState<{
    units: number;
    interdisciplinary: number;
    sea: number;
    users: number;
    exams: number;
    criteria?: number;
    calendars?: number;
    errors: string[];
  } | null>(null);

  // ── Export state ───────────────────────────────────────────────────────────
  const [exportLoading, setExportLoading] = useState(false);
  const [exportProgressMsg, setExportProgressMsg] = useState('');

  const handleExportExcelAll = async () => {
    setExportLoading(true);
    setExportProgressMsg('Préparation du fichier Excel...');
    try {
      await downloadCompleteExcelBackup((step) => {
        setExportProgressMsg(step);
      });
    } catch (e: any) {
      alert('Erreur lors de l\'exportation Excel : ' + (e.message || e));
    } finally {
      setExportLoading(false);
      setExportProgressMsg('');
    }
  };

  const handleExportCSVAll = async () => {
    setExportLoading(true);
    setExportProgressMsg('Préparation du fichier CSV...');
    try {
      await downloadCompleteCSVBackup((step) => {
        setExportProgressMsg(step);
      });
    } catch (e: any) {
      alert('Erreur lors de l\'exportation CSV : ' + (e.message || e));
    } finally {
      setExportLoading(false);
      setExportProgressMsg('');
    }
  };

  // ── Import file handler (Excel & CSV) ──────────────────────────────────────
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (importRef.current) importRef.current.value = '';

    const isCsv = file.name.toLowerCase().endsWith('.csv');
    const isExcel = file.name.toLowerCase().endsWith('.xlsx') || file.name.toLowerCase().endsWith('.xls');

    // Confirmation
    const confirmMsg = `Vous êtes sur le point de restaurer les données depuis le fichier "${file.name}".\n\n` +
      `Cette opération synchronisera et remplacera toutes les unités et plans correspondants pour garantir une base propre sans doublons.\n\n` +
      `Voulez-vous continuer ?`;

    if (!window.confirm(confirmMsg)) return;

    setImportStatus('loading');
    setImportMessage('Lecture et analyse du fichier en cours...');
    setImportStats(null);
    setImportProgress({ step: 'Initialisation...', percent: 5 });

    try {
      let result;
      if (isCsv) {
        // Restauration complète depuis CSV (.csv)
        result = await importAllDataFromCSV(file, (step, percent) => {
          setImportMessage(step);
          setImportProgress({ step, percent });
        });
      } else if (isExcel) {
        // Restauration complète depuis Excel (.xlsx)
        result = await importAllDataFromExcel(file, (step, percent) => {
          setImportMessage(step);
          setImportProgress({ step, percent });
        });
      } else {
        throw new Error('Format de fichier non pris en charge. Veuillez sélectionner un fichier .xlsx ou .csv.');
      }

      if (result.success) {
        setImportStatus('success');
        setImportMessage(result.message);
        setImportStats({
          units: result.stats.units,
          interdisciplinary: result.stats.interdisciplinary,
          sea: result.stats.sea,
          users: result.stats.users,
          exams: result.stats.exams,
          criteria: result.stats.criteria,
          calendars: result.stats.calendars,
          errors: result.stats.errors,
        });
        if (onImportCSV) onImportCSV(file);
        await loadUsers();
        await loadRequests();
      } else {
        setImportStatus('error');
        setImportMessage(result.message);
        if (result.stats?.errors?.length) {
          setImportStats({
            units: result.stats.units || 0,
            interdisciplinary: result.stats.interdisciplinary || 0,
            sea: result.stats.sea || 0,
            users: result.stats.users || 0,
            exams: result.stats.exams || 0,
            errors: result.stats.errors,
          });
        }
      }
    } catch (e: any) {
      setImportStatus('error');
      setImportMessage(e.message || 'Erreur lors de la lecture du fichier');
    } finally {
      setImportProgress(null);
    }
  };

  // ── Status badge ──────────────────────────────────────────────────────────
  const StatusBadge = ({ status }: { status: string }) => {
    const config: Record<string, { cls: string; label: string }> = {
      pending: { cls: 'bg-yellow-100 text-yellow-800 border-yellow-200', label: 'En attente' },
      approved: { cls: 'bg-green-100 text-green-800 border-green-200', label: 'Approuvée' },
      rejected: { cls: 'bg-red-100 text-red-800 border-red-200', label: 'Refusée' },
      completed: { cls: 'bg-blue-100 text-blue-800 border-blue-200', label: 'Terminée' },
    };
    const c = config[status] || config.pending;
    return <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${c.cls}`}>{c.label}</span>;
  };

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────

  const pendingCount = requests.filter(r => r.status === 'pending').length;

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[70] overflow-y-auto">
      <div className="min-h-screen p-4 flex items-start justify-center">
        <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl overflow-hidden">

          {/* Header */}
          <div className="bg-gradient-to-r from-slate-800 to-slate-900 text-white p-5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center">
                <Shield size={22} className="text-white" />
              </div>
              <div>
                <h2 className="text-xl font-bold">Panneau Administrateur</h2>
                <p className="text-slate-400 text-xs">Les Écoles Internationales Al-Kawthar</p>
              </div>
            </div>
            <button onClick={onClose} className="p-2 rounded-lg hover:bg-white/10 transition">
              <X size={20} />
            </button>
          </div>

          {/* Tabs */}
          <div className="border-b border-slate-200 flex overflow-x-auto">
            {[
              { id: 'users' as AdminTab, label: 'Enseignants', icon: <Users size={15} /> },
              { id: 'students' as AdminTab, label: `Élèves par classe (${allClassStudents.length})`, icon: <UserCheck size={15} /> },
              { id: 'copies' as AdminTab, label: 'Copies d\'élèves (Suppression Admin)', icon: <FileText size={15} /> },
              { id: 'requests' as AdminTab, label: `Demandes${pendingCount > 0 ? ` (${pendingCount})` : ''}`, icon: <Bell size={15} /> },
              { id: 'logos' as AdminTab, label: 'Logos (École & IB)', icon: <Award size={15} /> },
              { id: 'data' as AdminTab, label: 'Données', icon: <Database size={15} /> },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-6 py-3.5 text-sm font-semibold transition border-b-2 ${
                  activeTab === tab.id
                    ? 'border-indigo-600 text-indigo-700 bg-indigo-50'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                {tab.icon}{tab.label}
              </button>
            ))}
          </div>

          <div className="p-6">

            {/* ══ TAB: LOGOS ═══════════════════════════════════════════════════ */}
            {activeTab === 'logos' && (
              <div className="space-y-6">
                <div>
                  <h3 className="font-bold text-slate-800 text-base flex items-center gap-2 mb-1">
                    <Award size={18} className="text-blue-600" /> Gestion des Logos Permanents (École et IB)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Définissez les liens Google Drive ou URLs des logos officiels qui s'afficheront en permanence sur la couverture et les en-têtes de tous les livrets scolaires (modifiable à tout moment par l'administrateur).
                  </p>
                </div>

                {logoSavedMsg && (
                  <div className="bg-green-50 border border-green-200 text-green-700 rounded-xl p-4 text-sm flex items-center gap-2">
                    <CheckCircle size={18} /> Logos permanents mis à jour et enregistrés avec succès !
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* École Logo */}
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Logo de l'École (ex: Al-Kawthar) — Lien Google Drive ou URL
                      </label>
                      <input
                        type="text"
                        value={schoolLogoInput}
                        onChange={e => setSchoolLogoInput(e.target.value)}
                        placeholder="https://drive.google.com/file/d/... ou URL directe"
                        className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-xs bg-white focus:ring-2 focus:ring-blue-400 outline-none font-mono"
                      />
                    </div>
                    <div className="flex items-center gap-4 pt-2">
                      <div className="w-20 h-20 rounded-full border-2 border-blue-300 bg-white p-1 flex items-center justify-center overflow-hidden shadow-xs">
                        <img
                          src={schoolLogoInput ? convertGoogleDriveUrl(schoolLogoInput) : '/logo-alkawtar.png'}
                          alt="Preview École"
                          className="w-full h-full object-contain"
                          onError={e => {
                            e.currentTarget.src = '/logo-alkawtar.png';
                          }}
                        />
                      </div>
                      <div className="text-xs text-slate-500">
                        Aperçu du logo de l'école appliqué sur tous les livrets.
                      </div>
                    </div>
                  </div>

                  {/* IB Logo */}
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Logo de l'IB (World School) — Lien Google Drive ou URL
                      </label>
                      <input
                        type="text"
                        value={ibLogoInput}
                        onChange={e => setIbLogoInput(e.target.value)}
                        placeholder="https://drive.google.com/file/d/... ou URL directe"
                        className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-xs bg-white focus:ring-2 focus:ring-blue-400 outline-none font-mono"
                      />
                    </div>
                    <div className="flex items-center gap-4 pt-2">
                      <div className="w-20 h-20 rounded-full border-2 border-blue-300 bg-white p-1 flex items-center justify-center overflow-hidden shadow-xs">
                        {ibLogoInput ? (
                          <img
                            src={convertGoogleDriveUrl(ibLogoInput)}
                            alt="Preview IB"
                            className="w-full h-full object-contain"
                            onError={e => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                        ) : (
                          <div className="text-center text-[10px] text-slate-400 font-bold flex flex-col items-center justify-center h-full">
                            <span className="text-blue-600 font-serif text-lg">ib</span>
                            <span>WORLD SCHOOL</span>
                          </div>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        Aperçu du logo IB appliqué sur tous les livrets.
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-4">
                  <button
                    onClick={handleSaveLogos}
                    className="flex items-center gap-2 px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-bold shadow transition"
                  >
                    <Save size={16} /> Enregistrer les logos permanents
                  </button>
                </div>
              </div>
            )}

            {/* ══ TAB: USERS ═══════════════════════════════════════════════════ */}
            {activeTab === 'users' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-slate-700 flex items-center gap-2">
                    <Users size={16} /> Gestion des enseignants
                  </h3>
                  {!showAddForm && !editingUser && (
                    <button
                      onClick={() => { setShowAddForm(true); setEditingUser(null); cancelUserForm(); setShowAddForm(true); }}
                      className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow transition"
                    >
                      <Plus size={15} /> Ajouter un enseignant
                    </button>
                  )}
                </div>

                {/* Add/Edit form */}
                {(showAddForm || editingUser) && (
                  <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-5 space-y-4">
                    <h4 className="font-bold text-indigo-800 flex items-center gap-2">
                      {editingUser ? <Edit2 size={15} /> : <Plus size={15} />}
                      {editingUser ? `Modifier : ${editingUser.displayName}` : 'Nouvel enseignant'}
                    </h4>

                    {userFormError && (
                      <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-3 text-sm flex items-center gap-2">
                        <AlertCircle size={14} /> {userFormError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Nom affiché *</label>
                        <input
                          type="text"
                          value={newDisplayName}
                          onChange={e => setNewDisplayName(e.target.value)}
                          placeholder="Ex: Ahmed Bensalem"
                          className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-400 outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Nom d'utilisateur *</label>
                        <input
                          type="text"
                          value={newUsername}
                          onChange={e => setNewUsername(e.target.value)}
                          placeholder="Ex: ahmed.bensalem"
                          className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-400 outline-none"
                        />
                      </div>
                      <div className="relative">
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          Mot de passe {editingUser ? '(laisser vide = inchangé)' : '*'}
                        </label>
                        <input
                          type={showNewPassword ? 'text' : 'password'}
                          value={newPassword}
                          onChange={e => setNewPassword(e.target.value)}
                          placeholder={editingUser ? 'Nouveau mot de passe (optionnel)' : 'Mot de passe'}
                          className="w-full border border-slate-300 rounded-lg px-3 py-2 pr-10 text-sm focus:ring-2 focus:ring-indigo-400 outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword(v => !v)}
                          className="absolute right-2 bottom-2 text-slate-400 hover:text-slate-600"
                        >
                          {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>

                    {/* Matières */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-2">
                        Matières attribuées ({newSubjects.length} sélectionnée{newSubjects.length > 1 ? 's' : ''})
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {ALL_UNIQUE_SUBJECTS.map(subj => (
                          <button
                            key={subj}
                            type="button"
                            onClick={() => toggleSubject(subj)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition border ${
                              newSubjects.includes(subj)
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-slate-600 border-slate-300 hover:border-indigo-400'
                            }`}
                          >
                            {subj}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex gap-3">
                      <button
                        onClick={editingUser ? handleUpdateTeacher : handleCreateTeacher}
                        disabled={savingUser}
                        className="flex items-center gap-2 px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-xl text-sm font-semibold transition"
                      >
                        {savingUser ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                        {editingUser ? 'Enregistrer' : 'Créer l\'enseignant'}
                      </button>
                      <button
                        onClick={cancelUserForm}
                        className="px-5 py-2 bg-white border border-slate-300 text-slate-600 rounded-xl text-sm font-semibold hover:bg-slate-50 transition"
                      >
                        Annuler
                      </button>
                    </div>
                  </div>
                )}

                {/* Users list */}
                {usersLoading ? (
                  <div className="flex items-center gap-2 text-slate-500 py-8 justify-center">
                    <Loader2 size={16} className="animate-spin" /> Chargement...
                  </div>
                ) : usersError ? (
                  <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm">
                    {usersError}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {users.length === 0 ? (
                      <p className="text-slate-400 text-sm text-center py-8">Aucun utilisateur</p>
                    ) : (
                      users.map(user => (
                        <div key={user.id} className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-4 shadow-sm">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-sm flex-shrink-0 ${
                            user.role === 'admin' ? 'bg-gradient-to-br from-slate-700 to-slate-900' : 'bg-gradient-to-br from-blue-500 to-indigo-600'
                          }`}>
                            {user.displayName.charAt(0).toUpperCase()}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              <span className="font-semibold text-slate-800 text-sm">{user.displayName}</span>
                              <span className={`text-xs px-2 py-0.5 rounded-full font-medium border ${
                                user.role === 'admin'
                                  ? 'bg-slate-100 text-slate-700 border-slate-300'
                                  : 'bg-blue-100 text-blue-700 border-blue-200'
                              }`}>
                                {user.role === 'admin' ? '👑 Admin' : '👨‍🏫 Enseignant'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-400">@{user.username}</p>
                            {user.subjects && user.subjects.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1.5">
                                {user.subjects.map(s => (
                                  <span key={s} className="text-xs bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full border border-indigo-100">
                                    {s}
                                  </span>
                                ))}
                              </div>
                            )}
                            {user.role === 'admin' && (
                              <p className="text-xs text-slate-400 mt-1">Accès complet à toutes les matières</p>
                            )}
                          </div>
                          {user.role !== 'admin' && (
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <button
                                onClick={() => startEditUser(user)}
                                className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
                                title="Modifier"
                              >
                                <Edit2 size={14} />
                              </button>
                              <button
                                onClick={() => handleDeleteTeacher(user)}
                                className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition"
                                title="Supprimer"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ══ TAB: STUDENTS BY CLASS ═══════════════════════════════════════ */}
            {activeTab === 'students' && (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4">
                  <div>
                    <h3 className="font-bold text-slate-900 flex items-center gap-2 text-base">
                      <UserCheck size={18} className="text-indigo-600" />
                      Gestion des listes d'élèves par classe (PEI 1 à PEI 5 · DP 1 & DP 2)
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Ajoutez les noms des élèves par classe afin que la génération des codes d'accès d'évaluation et les livrets scolaires (PEI & Programme du Diplôme) soient automatiquement alimentés.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowBulkStudentBox(v => !v)}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs transition flex-shrink-0"
                  >
                    <FileText size={14} />
                    <span>{showBulkStudentBox ? 'Fermer l\'ajout en liste' : 'Coller une liste d\'élèves'}</span>
                  </button>
                </div>

                {/* Sélecteur de classe PEI 1 .. PEI 5 + DP 1 .. DP 2 */}
                <div className="flex items-center gap-2 flex-wrap">
                  {ALL_GRADES.map(grade => {
                    const count = allClassStudents.filter(s => s.grade === grade).length;
                    const isSelected = selectedStudentGrade === grade;
                    const isDp = isDPGrade(grade);
                    return (
                      <button
                        key={grade}
                        type="button"
                        onClick={() => {
                          setSelectedStudentGrade(grade);
                          setEditingStudentId(null);
                          setSelectedStudentIds({});
                          setStudentSectionFilter('all');
                        }}
                        className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border-2 transition ${
                          isSelected
                            ? isDp
                              ? 'border-blue-800 bg-blue-800 text-white shadow-sm'
                              : 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                            : isDp
                            ? 'border-blue-200 bg-blue-50/70 text-blue-900 hover:border-blue-400'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300'
                        }`}
                      >
                        <span>{grade}</span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                            isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {count} élève{count > 1 ? 's' : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Zone d'importation rapide par copier-coller */}
                {showBulkStudentBox && (
                  <div className="bg-slate-50 border-2 border-indigo-200 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <label className="text-xs font-bold text-indigo-950 uppercase tracking-wide">
                        📋 Importer une liste d'élèves pour la classe {selectedStudentGrade} (un élève par ligne)
                      </label>
                      <span className="text-[11px] text-slate-500">
                        Format : <code>Nom Prénom</code>, <code>Nom ; Matricule</code> ou <code>Nom ; Matricule ; Filles/Garçons</code>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold text-slate-700">Section par défaut pour cette liste :</span>
                      {[
                        { val: '' as const, label: 'Non assignée', cls: 'bg-white border-slate-300 text-slate-700', activeCls: 'bg-slate-700 border-slate-700 text-white' },
                        { val: 'filles' as const, label: 'Section Filles', cls: 'bg-white border-rose-200 text-rose-700 hover:bg-rose-50', activeCls: 'bg-rose-600 border-rose-600 text-white' },
                        { val: 'garcons' as const, label: 'Section Garçons', cls: 'bg-white border-sky-200 text-sky-700 hover:bg-sky-50', activeCls: 'bg-sky-600 border-sky-600 text-white' },
                      ].map(opt => (
                        <button
                          key={opt.val || 'none'}
                          type="button"
                          onClick={() => setBulkStudentSection(opt.val)}
                          className={`px-3 py-1 rounded-lg text-[11px] font-bold border transition ${
                            bulkStudentSection === opt.val ? opt.activeCls : opt.cls
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <textarea
                      value={bulkStudentText}
                      onChange={e => setBulkStudentText(e.target.value)}
                      rows={6}
                      placeholder={`Exemple :\nAdam Benali\nYasmine Mansouri ; 2026-002 ; Filles\nKarim Alami ; 2026-003 ; Garçons\nSara Toumi`}
                      className="w-full border border-slate-300 rounded-xl p-3 text-xs font-mono bg-white focus:ring-2 focus:ring-indigo-400 outline-none"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowBulkStudentBox(false)}
                        className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        Annuler
                      </button>
                      <button
                        type="button"
                        onClick={handleBulkImportStudents}
                        disabled={savingStudents || !bulkStudentText.trim()}
                        className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs transition disabled:opacity-50"
                      >
                        {savingStudents ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                        <span>
                          Enregistrer dans {selectedStudentGrade}
                          {bulkStudentSection === 'filles' ? ' (Section Filles)' : bulkStudentSection === 'garcons' ? ' (Section Garçons)' : ''}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Formulaire d'ajout individuel rapide */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-2.5">
                    ➕ Ajouter un élève en {selectedStudentGrade}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-5">
                      <input
                        type="text"
                        value={newStudentName}
                        onChange={e => setNewStudentName(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') handleAddSingleStudent(); }}
                        placeholder="Nom et Prénom de l'élève *"
                        className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-xs font-semibold focus:ring-2 focus:ring-indigo-400 outline-none"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="text"
                        value={newStudentNumber}
                        onChange={e => setNewStudentNumber(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') handleAddSingleStudent(); }}
                        placeholder="N° Matricule (auto si vide)"
                        className="w-full border border-slate-300 rounded-xl px-3.5 py-2 text-xs font-mono focus:ring-2 focus:ring-indigo-400 outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <select
                        value={newStudentSection}
                        onChange={e => setNewStudentSection(e.target.value as StudentSection | '')}
                        className="w-full h-full border border-slate-300 rounded-xl px-2.5 py-2 text-xs font-semibold bg-white focus:ring-2 focus:ring-indigo-400 outline-none"
                      >
                        <option value="">Section : —</option>
                        <option value="filles">Section Filles</option>
                        <option value="garcons">Section Garçons</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={handleAddSingleStudent}
                        disabled={savingStudents || !newStudentName.trim()}
                        className="w-full h-full flex items-center justify-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition disabled:opacity-50"
                      >
                        <Plus size={14} />
                        <span>Ajouter</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Message de confirmation de remplacement de matricules */}
                {matriculeUpdateNotice && (
                  <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xl px-4 py-3 text-xs font-bold flex items-center gap-2">
                    <CheckCircle size={16} className="text-emerald-600 flex-shrink-0" />
                    <span>{matriculeUpdateNotice}</span>
                  </div>
                )}

                {/* Tableau des élèves de la classe sélectionnée */}
                <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
                  <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-slate-800">
                        Liste officielle — {selectedStudentGrade}
                      </span>
                      <span className="text-xs text-slate-500">
                        · {studentsForCurrentGrade.length} élève{studentsForCurrentGrade.length > 1 ? 's' : ''} inscrit{studentsForCurrentGrade.length > 1 ? 's' : ''}
                      </span>
                    </div>
                    {studentsForCurrentGrade.length > 0 && (
                      <div className="flex items-center gap-2 flex-wrap">
                        {isBatchEditingMatricules ? (
                          <>
                            <button
                              type="button"
                              onClick={handleSaveBatchMatricules}
                              disabled={savingStudents}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs disabled:opacity-60"
                            >
                              {savingStudents ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                              <span>Enregistrer tous les matricules</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setIsBatchEditingMatricules(false);
                                setBatchMatriculeDrafts({});
                              }}
                              className="px-3 py-1.5 bg-white border border-slate-300 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-semibold"
                            >
                              Annuler
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={handleStartBatchEditMatricules}
                            className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
                          >
                            <Edit2 size={13} />
                            <span>Modifier plusieurs matricules</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleClearClass}
                          className="text-xs text-rose-600 hover:text-rose-800 font-semibold flex items-center gap-1 ml-1"
                        >
                          <Trash2 size={13} /> Vider la classe
                        </button>
                      </div>
                    )}
                  </div>

                  {studentsForCurrentGrade.length > 0 && (
                    <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-bold text-slate-500 mr-1">Sections :</span>
                        <button
                          type="button"
                          onClick={() => setStudentSectionFilter('all')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                            studentSectionFilter === 'all'
                              ? 'bg-slate-800 border-slate-800 text-white'
                              : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          Toutes ({studentsForCurrentGrade.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setStudentSectionFilter('filles')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                            studentSectionFilter === 'filles'
                              ? 'bg-rose-600 border-rose-600 text-white'
                              : 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100'
                          }`}
                        >
                          Section Filles ({fillesCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setStudentSectionFilter('garcons')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                            studentSectionFilter === 'garcons'
                              ? 'bg-sky-600 border-sky-600 text-white'
                              : 'bg-sky-50 border-sky-200 text-sky-800 hover:bg-sky-100'
                          }`}
                        >
                          Section Garçons ({garconsCount})
                        </button>
                        {unassignedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setStudentSectionFilter('unassigned')}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                              studentSectionFilter === 'unassigned'
                                ? 'bg-amber-600 border-amber-600 text-white'
                                : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                            }`}
                          >
                            Non assignés ({unassignedCount})
                          </button>
                        )}
                      </div>

                      <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={groupStudentsBySection}
                          onChange={e => setGroupStudentsBySection(e.target.checked)}
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>Grouper par section</span>
                      </label>
                    </div>
                  )}

                  {selectedIdsList.length > 0 && (
                    <div className="px-4 py-2.5 bg-indigo-50 border-b border-indigo-200 flex items-center justify-between flex-wrap gap-2">
                      <span className="text-xs font-bold text-indigo-950">
                        {selectedIdsList.length} élève{selectedIdsList.length > 1 ? 's' : ''} sélectionné{selectedIdsList.length > 1 ? 's' : ''}
                      </span>
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => handleBatchAssignSection('filles')}
                          disabled={savingStudents}
                          className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold transition disabled:opacity-50"
                        >
                          Affecter → Section Filles
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBatchAssignSection('garcons')}
                          disabled={savingStudents}
                          className="px-3 py-1 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-[11px] font-bold transition disabled:opacity-50"
                        >
                          Affecter → Section Garçons
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBatchAssignSection('')}
                          disabled={savingStudents}
                          className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-[11px] font-semibold transition disabled:opacity-50"
                        >
                          Retirer section
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedStudentIds({})}
                          className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-800 font-semibold"
                        >
                          Annuler
                        </button>
                      </div>
                    </div>
                  )}

                  {studentsLoading ? (
                    <div className="p-8 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
                      <Loader2 size={16} className="animate-spin" /> Chargement de la liste des élèves...
                    </div>
                  ) : studentsForCurrentGrade.length === 0 ? (
                    <div className="p-10 text-center text-slate-400">
                      <Users size={30} className="mx-auto mb-2 opacity-30" />
                      <p className="text-xs font-semibold text-slate-600">
                        Aucun élève enregistré pour la classe {selectedStudentGrade}.
                      </p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Ajoutez les élèves ci-dessus ou collez votre liste de classe pour générer automatiquement leurs codes d'évaluation nominatifs.
                      </p>
                    </div>
                  ) : filteredStudentsForCurrentGrade.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 text-xs">
                      Aucun élève dans cette section pour {selectedStudentGrade}.
                    </div>
                  ) : (
                    <div className="overflow-x-auto max-h-[28rem] overflow-y-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 sticky top-0 z-10">
                          <tr>
                            <th className="px-3 py-2.5 w-9 text-center">
                              <input
                                type="checkbox"
                                checked={
                                  filteredStudentsForCurrentGrade.length > 0 &&
                                  filteredStudentsForCurrentGrade.every(s => selectedStudentIds[s.id])
                                }
                                onChange={e => {
                                  const checked = e.target.checked;
                                  setSelectedStudentIds(prev => {
                                    const next = { ...prev };
                                    filteredStudentsForCurrentGrade.forEach(s => {
                                      if (checked) next[s.id] = true;
                                      else delete next[s.id];
                                    });
                                    return next;
                                  });
                                }}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                title="Tout sélectionner dans la vue"
                              />
                            </th>
                            <th className="px-3 py-2.5 w-10">#</th>
                            <th className="px-4 py-2.5">Nom & Prénom de l'élève</th>
                            <th className="px-4 py-2.5">N° Matricule</th>
                            <th className="px-3 py-2.5">Section</th>
                            <th className="px-4 py-2.5">Aperçu Code Évaluation</th>
                            <th className="px-4 py-2.5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(() => {
                            const shouldGroup = groupStudentsBySection && studentSectionFilter === 'all' && hasAnySectionInGrade;
                            const renderRow = (stu: ClassStudent, displayIdx: number) => {
                              const isEditing = editingStudentId === stu.id;
                              const batchDraft = batchMatriculeDrafts[stu.id];
                              const stuSection = normalizeStudentSection(stu.section);
                              return (
                                <tr key={stu.id} className="hover:bg-slate-50/80 transition">
                                  <td className="px-3 py-2.5 text-center">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(selectedStudentIds[stu.id])}
                                      onChange={e => {
                                        const checked = e.target.checked;
                                        setSelectedStudentIds(prev => {
                                          const next = { ...prev };
                                          if (checked) next[stu.id] = true;
                                          else delete next[stu.id];
                                          return next;
                                        });
                                      }}
                                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                    />
                                  </td>
                                  <td className="px-3 py-2.5 font-bold text-slate-400">{displayIdx + 1}</td>
                                  <td className="px-4 py-2.5">
                                    {isBatchEditingMatricules ? (
                                      <input
                                        type="text"
                                        value={batchDraft?.name ?? stu.name}
                                        onChange={e =>
                                          setBatchMatriculeDrafts(prev => ({
                                            ...prev,
                                            [stu.id]: {
                                              name: e.target.value,
                                              studentNumber: prev[stu.id]?.studentNumber ?? stu.studentNumber,
                                              section: prev[stu.id]?.section ?? stuSection,
                                            },
                                          }))
                                        }
                                        className="w-full border border-indigo-300 rounded-lg px-2.5 py-1 text-xs font-bold bg-white"
                                      />
                                    ) : isEditing ? (
                                      <input
                                        type="text"
                                        value={editStudentName}
                                        onChange={e => setEditStudentName(e.target.value)}
                                        className="w-full border border-indigo-300 rounded-lg px-2.5 py-1 text-xs font-bold"
                                      />
                                    ) : (
                                      <span className="font-bold text-slate-900">{stu.name}</span>
                                    )}
                                  </td>
                                  <td className="px-4 py-2.5">
                                    {isBatchEditingMatricules ? (
                                      <input
                                        type="text"
                                        value={batchDraft?.studentNumber ?? stu.studentNumber}
                                        onChange={e =>
                                          setBatchMatriculeDrafts(prev => ({
                                            ...prev,
                                            [stu.id]: {
                                              name: prev[stu.id]?.name ?? stu.name,
                                              studentNumber: e.target.value.toUpperCase(),
                                              section: prev[stu.id]?.section ?? stuSection,
                                            },
                                          }))
                                        }
                                        className="w-40 border-2 border-indigo-300 focus:border-indigo-600 rounded-lg px-2.5 py-1 text-xs font-mono font-bold text-indigo-950 uppercase bg-indigo-50/40 outline-none"
                                      />
                                    ) : isEditing ? (
                                      <input
                                        type="text"
                                        value={editStudentNumber}
                                        onChange={e => setEditStudentNumber(e.target.value.toUpperCase())}
                                        className="w-36 border border-indigo-300 rounded-lg px-2.5 py-1 text-xs font-mono uppercase"
                                      />
                                    ) : (
                                      <span className="font-mono text-slate-700 font-semibold">{stu.studentNumber}</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    {isBatchEditingMatricules ? (
                                      <select
                                        value={batchDraft?.section ?? stuSection}
                                        onChange={e =>
                                          setBatchMatriculeDrafts(prev => ({
                                            ...prev,
                                            [stu.id]: {
                                              name: prev[stu.id]?.name ?? stu.name,
                                              studentNumber: prev[stu.id]?.studentNumber ?? stu.studentNumber,
                                              section: e.target.value as StudentSection | '',
                                            },
                                          }))
                                        }
                                        className="border border-indigo-300 rounded-lg px-2 py-1 text-[11px] font-bold bg-white"
                                      >
                                        <option value="">Non assignée</option>
                                        <option value="filles">Filles</option>
                                        <option value="garcons">Garçons</option>
                                      </select>
                                    ) : isEditing ? (
                                      <select
                                        value={editStudentSection}
                                        onChange={e => setEditStudentSection(e.target.value as StudentSection | '')}
                                        className="border border-indigo-300 rounded-lg px-2 py-1 text-[11px] font-bold bg-white"
                                      >
                                        <option value="">Non assignée</option>
                                        <option value="filles">Filles</option>
                                        <option value="garcons">Garçons</option>
                                      </select>
                                    ) : (
                                      <select
                                        value={stuSection}
                                        disabled={savingStudents}
                                        onChange={e => handleQuickUpdateStudentSection(stu, e.target.value as StudentSection | '')}
                                        className={`rounded-lg px-2 py-1 text-[11px] font-bold border outline-none cursor-pointer transition ${
                                          stuSection === 'filles'
                                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                                            : stuSection === 'garcons'
                                            ? 'bg-sky-50 border-sky-200 text-sky-800'
                                            : 'bg-slate-50 border-slate-200 text-slate-500'
                                        }`}
                                      >
                                        <option value="">Non assignée</option>
                                        <option value="filles">Filles</option>
                                        <option value="garcons">Garçons</option>
                                      </select>
                                    )}
                                  </td>
                                  <td className="px-4 py-2.5">
                                    <span className="font-mono text-[11px] text-indigo-700 font-bold">
                                      EVAL-XXXX-{String(displayIdx + 1).padStart(2, '0')} → {stu.name}
                                    </span>
                                  </td>
                                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                    {isBatchEditingMatricules ? (
                                      <span className="text-[11px] text-indigo-600 font-semibold">
                                        {(batchDraft?.studentNumber || '').trim().toUpperCase() !== (stu.studentNumber || '').trim().toUpperCase() ||
                                        (batchDraft?.section ?? stuSection) !== stuSection
                                          ? '🔄 Sera mis à jour'
                                          : 'Inchangé'}
                                      </span>
                                    ) : isEditing ? (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => handleSaveStudentEdit(stu.id)}
                                          className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-[11px] font-bold"
                                        >
                                          Enregistrer
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditingStudentId(null)}
                                          className="px-2 py-1 bg-slate-100 text-slate-600 rounded-lg text-[11px]"
                                        >
                                          Annuler
                                        </button>
                                      </div>
                                    ) : (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingStudentId(stu.id);
                                            setEditStudentName(stu.name);
                                            setEditStudentNumber(stu.studentNumber);
                                            setEditStudentSection(stuSection);
                                          }}
                                          className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
                                          title="Modifier l'élève"
                                        >
                                          <Edit2 size={13} />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteStudent(stu)}
                                          className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition"
                                          title="Supprimer l'élève"
                                        >
                                          <Trash2 size={13} />
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            };

                            if (!shouldGroup) {
                              return filteredStudentsForCurrentGrade.map((stu, idx) => renderRow(stu, idx));
                            }

                            const groups: { key: string; title: string; badgeCls: string; rowCls: string; items: ClassStudent[] }[] = [
                              {
                                key: 'filles',
                                title: 'Section Filles',
                                badgeCls: 'bg-rose-600 text-white',
                                rowCls: 'bg-rose-50/90 border-y border-rose-200 text-rose-900',
                                items: filteredStudentsForCurrentGrade.filter(s => normalizeStudentSection(s.section) === 'filles'),
                              },
                              {
                                key: 'garcons',
                                title: 'Section Garçons',
                                badgeCls: 'bg-sky-600 text-white',
                                rowCls: 'bg-sky-50/90 border-y border-sky-200 text-sky-900',
                                items: filteredStudentsForCurrentGrade.filter(s => normalizeStudentSection(s.section) === 'garcons'),
                              },
                              {
                                key: 'unassigned',
                                title: 'Section non assignée',
                                badgeCls: 'bg-slate-600 text-white',
                                rowCls: 'bg-slate-100/90 border-y border-slate-200 text-slate-700',
                                items: filteredStudentsForCurrentGrade.filter(s => normalizeStudentSection(s.section) === ''),
                              },
                            ].filter(g => g.items.length > 0);

                            return groups.map(group => (
                              <React.Fragment key={group.key}>
                                <tr className={group.rowCls}>
                                  <td colSpan={7} className="px-4 py-2 text-[11px] font-black uppercase tracking-wide">
                                    <div className="flex items-center gap-2">
                                      <span>{group.title}</span>
                                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${group.badgeCls}`}>
                                        {group.items.length} élève{group.items.length > 1 ? 's' : ''}
                                      </span>
                                    </div>
                                  </td>
                                </tr>
                                {group.items.map((stu, idx) => renderRow(stu, idx))}
                              </React.Fragment>
                            ));
                          })()}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ══ TAB: COPIES D'ÉLÈVES (CORRECTION IA PAR MATIÈRE & SUPPRESSION ADMIN SEUL) ══ */}
            {activeTab === 'copies' && (
              <div className="space-y-4">
                {/* ── Correction automatique groupée par matière (TOUTES les unités) — Admin uniquement ── */}
                {(() => {
                  const uniqueSubjects = Array.from(
                    new Set(adminEvaluations.map(ev => (ev.subject || '').trim()).filter(Boolean))
                  ).sort((a, b) => a.localeCompare(b, 'fr'));

                  const uniqueGradesForSubject = Array.from(
                    new Set(
                      adminEvaluations
                        .filter(ev => !batchSubject || (ev.subject || '').trim().toLowerCase() === batchSubject.trim().toLowerCase())
                        .map(ev => (ev.grade || '').trim())
                        .filter(Boolean)
                    )
                  ).sort((a, b) => a.localeCompare(b, 'fr'));

                  const matchedEvals = adminEvaluations.filter(ev => {
                    if (!batchSubject) return false;
                    const sameSub = (ev.subject || '').trim().toLowerCase() === batchSubject.trim().toLowerCase();
                    const sameGrade = batchGradeFilter === 'ALL' || (ev.grade || '').trim() === batchGradeFilter;
                    return sameSub && sameGrade && Boolean(ev.id);
                  });

                  let totalSubs = 0;
                  let gradedSubs = 0;
                  matchedEvals.forEach(ev => {
                    const subs = adminSubmissionsByEval[ev.id!] || [];
                    totalSubs += subs.length;
                    gradedSubs += subs.filter(s => s.status === 'graded').length;
                  });
                  const pendingSubs = totalSubs - gradedSubs;

                  return (
                    <div className="bg-gradient-to-r from-purple-50 via-indigo-50 to-emerald-50 border-2 border-purple-200 rounded-2xl p-4 space-y-3 shadow-xs">
                      <div className="flex items-start justify-between flex-wrap gap-3">
                        <div>
                          <h3 className="font-black text-purple-950 text-sm flex items-center gap-2">
                            <Sparkles size={16} className="text-purple-700" />
                            Correction automatique IA par matière (Toutes les unités ensemble)
                          </h3>
                          <p className="text-xs text-purple-800/80 mt-0.5">
                            Corrige en une seule fois toutes les copies des élèves d'une matière (toutes unités confondues) et transfère les notes vers les livrets scolaires en conservant intactes les notes saisies manuellement.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-end gap-3">
                        <div className="flex flex-col gap-1 min-w-[210px]">
                          <label className="text-[11px] font-bold text-purple-900">Matière</label>
                          <select
                            value={batchSubject}
                            disabled={isAdminBatchGrading || uniqueSubjects.length === 0}
                            onChange={e => {
                              setBatchSubject(e.target.value);
                              setBatchGradeFilter('ALL');
                            }}
                            className="px-3 py-2 bg-white border border-purple-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-purple-500 disabled:opacity-60"
                          >
                            {uniqueSubjects.length === 0 ? (
                              <option value="">Aucune matière disponible</option>
                            ) : (
                              uniqueSubjects.map(sub => (
                                <option key={sub} value={sub}>{sub}</option>
                              ))
                            )}
                          </select>
                        </div>

                        <div className="flex flex-col gap-1 min-w-[160px]">
                          <label className="text-[11px] font-bold text-purple-900">Classe (optionnel)</label>
                          <select
                            value={batchGradeFilter}
                            disabled={isAdminBatchGrading}
                            onChange={e => setBatchGradeFilter(e.target.value)}
                            className="px-3 py-2 bg-white border border-purple-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-purple-500 disabled:opacity-60"
                          >
                            <option value="ALL">Toutes les classes</option>
                            {uniqueGradesForSubject.map(g => (
                              <option key={g} value={g}>{g}</option>
                            ))}
                          </select>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 ml-auto">
                          <span className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-[11px] font-bold text-slate-700">
                            {matchedEvals.length} unité(s) · {totalSubs} copie(s) ·{' '}
                            <span className="text-amber-700">{pendingSubs} à corriger</span> ·{' '}
                            <span className="text-emerald-700">{gradedSubs} corrigée(s)</span>
                          </span>
                          <button
                            type="button"
                            disabled={isAdminBatchGrading || pendingSubs === 0 || !batchSubject}
                            onClick={() => handleAdminBatchGradeSubject('ungraded')}
                            className="px-3.5 py-2 bg-purple-700 hover:bg-purple-800 disabled:bg-slate-300 disabled:text-slate-500 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition"
                          >
                            <Sparkles size={14} />
                            <span>Corriger les {pendingSubs} non corrigée(s)</span>
                          </button>
                          <button
                            type="button"
                            disabled={isAdminBatchGrading || totalSubs === 0 || !batchSubject}
                            onClick={() => handleAdminBatchGradeSubject('all')}
                            className="px-3 py-2 bg-white hover:bg-indigo-50 disabled:opacity-50 text-indigo-800 border border-indigo-300 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
                          >
                            <Sparkles size={13} />
                            <span>Recorriger tout ({totalSubs})</span>
                          </button>
                        </div>
                      </div>

                      {isAdminBatchGrading && adminBatchProgress && (
                        <div className="p-3.5 bg-white border border-purple-200 rounded-xl space-y-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 text-xs font-black text-purple-950">
                              <Loader2 size={14} className="animate-spin text-purple-600" />
                              <span>
                                {adminBatchProgress.current} / {adminBatchProgress.total} —{' '}
                                <span className="text-indigo-700">{adminBatchProgress.currentGrade} · {adminBatchProgress.currentEvalTitle}</span>{' '}
                                — {adminBatchProgress.currentStudentName}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-bold text-emerald-700">✓ {adminBatchProgress.succeeded}</span>
                              {adminBatchProgress.failed > 0 && (
                                <span className="text-[11px] font-bold text-rose-700">✕ {adminBatchProgress.failed}</span>
                              )}
                              <button
                                type="button"
                                onClick={() => { adminBatchCancelRef.current = true; }}
                                className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold transition"
                              >
                                Arrêter
                              </button>
                            </div>
                          </div>
                          <div className="w-full h-2.5 bg-purple-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-purple-600 transition-all duration-300"
                              style={{
                                width: `${Math.round((adminBatchProgress.current / Math.max(1, adminBatchProgress.total)) * 100)}%`,
                              }}
                            />
                          </div>
                        </div>
                      )}

                      {!isAdminBatchGrading && adminBatchSummary && (
                        <div className={`p-3 rounded-xl border flex items-start justify-between gap-3 text-xs ${
                          adminBatchSummary.failed > 0
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        }`}>
                          <div className="space-y-1">
                            <p className="font-black">
                              {adminBatchSummary.stopped ? '⏹️ Correction interrompue : ' : '✅ Correction terminée : '}
                              {adminBatchSummary.succeeded} / {adminBatchSummary.total} copie(s) corrigée(s) pour « {adminBatchSummary.subject} » ({adminBatchSummary.gradeLabel}, {adminBatchSummary.evalCount} unité(s)).
                            </p>
                            <p className="text-[11px] opacity-80">
                              Les notes ont été transférées vers les livrets scolaires (notes manuelles conservées).
                            </p>
                            {adminBatchSummary.errors.length > 0 && (
                              <ul className="list-disc list-inside text-[11px] text-rose-700 mt-1">
                                {adminBatchSummary.errors.slice(0, 5).map((e, idx) => (
                                  <li key={idx}>{e}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setAdminBatchSummary(null)}
                            className="p-1 rounded-lg hover:bg-black/5 transition shrink-0"
                            title="Fermer"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="flex items-center justify-between flex-wrap gap-3 bg-rose-50 border border-rose-200 rounded-2xl p-4">
                  <div>
                    <h3 className="font-bold text-rose-950 text-sm flex items-center gap-2">
                      <Shield size={16} className="text-rose-700" />
                      Suppression des copies d'élèves (Réservée exclusivement à l'Administrateur)
                    </h3>
                    <p className="text-xs text-rose-800 mt-0.5">
                      Seul l'Administrateur peut supprimer la copie d'un élève après avoir coché la validation explicite ci-dessous.
                    </p>
                  </div>
                  <button
                    onClick={loadAdminCopies}
                    disabled={isAdminBatchGrading}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-rose-100 disabled:opacity-50 text-rose-800 border border-rose-300 rounded-xl text-xs font-bold transition"
                  >
                    <RefreshCw size={13} /> Actualiser les copies
                  </button>
                </div>

                {copiesLoading ? (
                  <div className="py-12 text-center text-slate-500 text-xs flex items-center justify-center gap-2">
                    <Loader2 size={18} className="animate-spin text-indigo-600" /> Chargement des évaluations et copies d'élèves...
                  </div>
                ) : (
                  <div className="space-y-4">
                    {adminEvaluations.filter(ev => ev.id && (adminSubmissionsByEval[ev.id]?.length || 0) > 0).length === 0 ? (
                      <div className="p-10 text-center bg-slate-50 border border-slate-200 rounded-2xl text-slate-500 text-xs">
                        Aucune copie d'élève soumise pour le moment.
                      </div>
                    ) : (
                      adminEvaluations
                        .filter(ev => ev.id && (adminSubmissionsByEval[ev.id]?.length || 0) > 0)
                        .map(ev => {
                          const subs = adminSubmissionsByEval[ev.id!] || [];
                          const evGradedCount = subs.filter(s => s.status === 'graded').length;
                          return (
                            <div key={ev.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                              <div className="bg-slate-800 text-white px-4 py-3 flex items-center justify-between flex-wrap gap-2">
                                <div>
                                  <span className="text-[10px] font-bold uppercase tracking-wider bg-indigo-500/40 px-2 py-0.5 rounded mr-2">
                                    {ev.subject} · {ev.grade}
                                  </span>
                                  <span className="font-bold text-sm">{ev.title}</span>
                                </div>
                                <span className="text-xs font-mono bg-white/10 px-2.5 py-0.5 rounded">
                                  Code : {ev.accessCode} · {evGradedCount}/{subs.length} corrigée(s)
                                </span>
                              </div>

                              <div className="overflow-x-auto">
                                <table className="w-full text-xs text-left">
                                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                                    <tr>
                                      <th className="px-4 py-2.5">Élève</th>
                                      <th className="px-4 py-2.5">Matricule</th>
                                      <th className="px-4 py-2.5">Remise</th>
                                      <th className="px-4 py-2.5">Statut / Notes</th>
                                      <th className="px-4 py-2.5">Validation Administrateur</th>
                                      <th className="px-4 py-2.5 text-right">Suppression</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {subs.map(sub => {
                                      const isValidated = Boolean(validatedCopyIds[sub.id]);
                                      const shouldReset = resetMatriculeCopyIds[sub.id] !== false;
                                      const isGraded = sub.status === 'graded';
                                      return (
                                        <tr key={sub.id} className="hover:bg-slate-50">
                                          <td className="px-4 py-3 font-bold text-slate-900">{sub.studentName}</td>
                                          <td className="px-4 py-3 font-mono font-bold text-indigo-700">{sub.studentNumber}</td>
                                          <td className="px-4 py-3 text-slate-500">
                                            {new Date(sub.submittedAt).toLocaleString('fr-FR')}
                                          </td>
                                          <td className="px-4 py-3">
                                            <div className="flex flex-wrap items-center gap-1">
                                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                                isGraded
                                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                                  : 'bg-amber-100 text-amber-800 border border-amber-300'
                                              }`}>
                                                {isGraded ? '✓ Corrigée' : '⏳ À corriger'}
                                              </span>
                                              {isGraded && sub.criteriaScores && Object.entries(sub.criteriaScores).map(([c, sc]) => (
                                                <span key={c} className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-[10px] font-bold text-slate-700">
                                                  {c}:{sc}
                                                </span>
                                              ))}
                                            </div>
                                          </td>
                                          <td className="px-4 py-3 space-y-1">
                                            <label className="flex items-center gap-2 cursor-pointer font-bold text-rose-900">
                                              <input
                                                type="checkbox"
                                                checked={isValidated}
                                                onChange={e =>
                                                  setValidatedCopyIds(prev => ({ ...prev, [sub.id]: e.target.checked }))
                                                }
                                                className="w-4 h-4 accent-rose-600 rounded"
                                              />
                                              <span>✓ Je valide la suppression de cette copie</span>
                                            </label>
                                            <label className="flex items-center gap-2 cursor-pointer text-[11px] text-slate-600">
                                              <input
                                                type="checkbox"
                                                checked={shouldReset}
                                                onChange={e =>
                                                  setResetMatriculeCopyIds(prev => ({ ...prev, [sub.id]: e.target.checked }))
                                                }
                                                className="w-3.5 h-3.5 accent-indigo-600 rounded"
                                              />
                                              <span>Réouvrir le matricule de l'élève</span>
                                            </label>
                                          </td>
                                          <td className="px-4 py-3 text-right">
                                            <button
                                              type="button"
                                              disabled={!isValidated || deletingCopyId === sub.id}
                                              onClick={() => handleAdminDeleteCopy(ev, sub)}
                                              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl font-bold text-xs transition inline-flex items-center gap-1.5"
                                            >
                                              <Trash2 size={13} />
                                              <span>
                                                {deletingCopyId === sub.id ? 'Suppression…' : 'Supprimer la copie'}
                                              </span>
                                            </button>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          );
                        })
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ══ TAB: REQUESTS ════════════════════════════════════════════════ */}
            {activeTab === 'requests' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <h3 className="font-bold text-slate-700 flex items-center gap-2">
                    <Bell size={16} /> Validation des modifications enseignants
                  </h3>
                  <div className="flex gap-2">
                    {(['all', 'pending', 'approved', 'rejected', 'completed'] as const).map(f => (
                      <button
                        key={f}
                        onClick={() => setRequestFilter(f === 'all' ? '' : f)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                          (f === 'all' && requestFilter === '') || requestFilter === f
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {f === 'all' ? 'Toutes' : f === 'pending' ? 'En attente' : f === 'approved' ? 'Acceptées' : f === 'rejected' ? 'Refusées (Annulées)' : 'Terminées'}
                      </button>
                    ))}
                    <button onClick={loadRequests} className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg transition" title="Actualiser">
                      <RefreshCw size={14} />
                    </button>
                  </div>
                </div>

                <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 text-xs text-indigo-900 flex items-start gap-2.5">
                  <AlertCircle size={15} className="text-indigo-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <strong>Fonctionnement sans blocage :</strong> Les ajouts, modifications et suppressions d'unités effectués par les enseignants s'appliquent immédiatement afin de ne jamais les bloquer. Cliquez sur <strong>Accepter</strong> pour confirmer définitivement le changement, ou sur <strong>Refuser &amp; Annuler</strong> pour annuler la modification et restaurer automatiquement l'état précédent.
                  </div>
                </div>

                {requestsLoading ? (
                  <div className="flex items-center gap-2 text-slate-500 py-8 justify-center">
                    <Loader2 size={16} className="animate-spin" /> Chargement...
                  </div>
                ) : requests.length === 0 ? (
                  <div className="text-center py-12 text-slate-400">
                    <Bell size={32} className="mx-auto mb-2 opacity-30" />
                    <p>Aucune modification {requestFilter === 'pending' ? 'en attente' : ''}</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {requests.map(req => (
                      <RequestCard
                        key={req.id}
                        request={req}
                        onApprove={(note) => handleRequestAction(req.id!, 'approved', note)}
                        onReject={(note) => handleRequestAction(req.id!, 'rejected', note)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ══ TAB: DATA ════════════════════════════════════════════════════ */}
            {activeTab === 'data' && (
              <div className="space-y-6">
                <div>
                  <h3 className="font-bold text-slate-800 text-lg flex items-center gap-2">
                    <Database className="text-indigo-600" size={20} /> Sauvegarde et Restauration Complète
                  </h3>
                  <p className="text-sm text-slate-600 mt-1">
                    Exportez et importez toutes vos données (Unités, Matières, Classes, Enseignants, Projets Interdisciplinaires, SEA, Évaluations, Critères IB et Calendriers) dans un seul fichier Excel sécurisé.
                  </p>
                </div>

                {/* Export Card - EXCEL */}
                <div className="bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-200 rounded-2xl p-6 shadow-sm">
                  <div className="flex items-start justify-between">
                    <div>
                      <h4 className="font-bold text-emerald-900 text-base mb-1.5 flex items-center gap-2">
                        <FileSpreadsheet className="text-emerald-700" size={20} /> Sauvegarde Complète — Format Excel (.xlsx)
                      </h4>
                      <p className="text-sm text-emerald-800 mb-4 max-w-xl">
                        Génère un classeur Excel multi-feuilles avec l'intégralité des données de votre établissement. Vous pourrez réimporter ce fichier à tout moment sans perte d'information, même en cas de changement de cluster MongoDB ou de réinitialisation.
                      </p>
                      <div className="flex flex-wrap gap-2 text-xs text-emerald-700 font-medium mb-4">
                        <span className="bg-emerald-100/80 px-2.5 py-1 rounded-md">✓ Unités PEI</span>
                        <span className="bg-emerald-100/80 px-2.5 py-1 rounded-md">✓ Projets Interdisciplinaires</span>
                        <span className="bg-emerald-100/80 px-2.5 py-1 rounded-md">✓ Évaluations & SEA</span>
                        <span className="bg-emerald-100/80 px-2.5 py-1 rounded-md">✓ Comptes Enseignants</span>
                        <span className="bg-emerald-100/80 px-2.5 py-1 rounded-md">✓ Critères IB & Calendriers</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      onClick={handleExportExcelAll}
                      disabled={exportLoading}
                      className="flex items-center gap-2 px-6 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-sm font-bold shadow-md hover:shadow-lg transition"
                    >
                      {exportLoading ? (
                        <>
                          <Loader2 size={16} className="animate-spin" /> {exportProgressMsg || 'Exportation en cours...'}
                        </>
                      ) : (
                        <>
                          <Download size={16} /> Sauvegarde Complète (Excel .xlsx)
                        </>
                      )}
                    </button>

                    <button
                      onClick={handleExportCSVAll}
                      disabled={exportLoading}
                      className="flex items-center gap-2 px-5 py-3 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-sm font-bold shadow-md hover:shadow-lg transition"
                      title="Sauvegarde complète au format standard CSV (UTF-8 avec BOM)"
                    >
                      <Download size={16} /> Sauvegarde Complète (CSV .csv)
                    </button>

                    {onExportCSV && (
                      <button
                        onClick={onExportCSV}
                        className="flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-semibold shadow-sm transition"
                        title="Export simple au format CSV"
                      >
                        <FileText size={14} /> Export CSV Simple
                      </button>
                    )}
                  </div>
                </div>

                {/* Import Card */}
                <div className="bg-gradient-to-br from-indigo-50 to-blue-50 border border-indigo-200 rounded-2xl p-6 shadow-sm">
                  <h4 className="font-bold text-indigo-900 text-base mb-1.5 flex items-center gap-2">
                    <Upload className="text-indigo-700" size={20} /> Restauration & Import — Excel (.xlsx) / CSV (.csv)
                  </h4>
                  <p className="text-sm text-indigo-800 mb-3 max-w-xl">
                    Restaurez instantanément l'ensemble de vos données depuis un fichier Excel (<code>.xlsx</code>) ou CSV (<code>.csv</code>). Le système analyse automatiquement les colonnes, remplace les unités et plans sans créer de doublons, et réinjecte toutes les données dans votre base.
                  </p>

                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 mb-4 text-xs text-amber-900 flex items-start gap-2.5">
                    <AlertCircle size={16} className="text-amber-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold">Sécurité des données :</span> L'import consolide et restaure les données sans écraser arbitrairement les informations existantes. Idéal pour synchroniser un nouveau cluster de base de données.
                    </div>
                  </div>

                  <input
                    ref={importRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleImportFile}
                    className="hidden"
                  />

                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => importRef.current?.click()}
                      disabled={importStatus === 'loading'}
                      className="flex items-center gap-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-xl text-sm font-bold shadow-md hover:shadow-lg transition"
                    >
                      {importStatus === 'loading' ? (
                        <>
                          <Loader2 size={16} className="animate-spin" /> {importMessage || 'Restauration en cours...'}
                        </>
                      ) : (
                        <>
                          <Upload size={16} /> Sélectionner un fichier de sauvegarde (.xlsx / .csv)
                        </>
                      )}
                    </button>
                  </div>

                  {/* Progress bar */}
                  {importProgress && (
                    <div className="mt-4 bg-white border border-indigo-100 rounded-xl p-3 shadow-sm">
                      <div className="flex justify-between text-xs font-semibold text-indigo-800 mb-1">
                        <span>{importProgress.step}</span>
                        <span>{importProgress.percent}%</span>
                      </div>
                      <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                        <div
                          className="bg-indigo-600 h-2 rounded-full transition-all duration-300"
                          style={{ width: `${importProgress.percent}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Résultat import */}
                  {importStatus === 'success' && (
                    <div className="mt-4 bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm text-emerald-900">
                      <div className="flex items-start gap-2.5">
                        <CheckCircle size={18} className="text-emerald-600 flex-shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold">{importMessage}</p>
                          {importStats && (
                            <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-medium">
                              <span className="bg-emerald-100/70 p-2 rounded-lg text-emerald-800">
                                📘 Unités : <strong>{importStats.units}</strong>
                              </span>
                              <span className="bg-emerald-100/70 p-2 rounded-lg text-emerald-800">
                                🔗 Interdisciplinaire : <strong>{importStats.interdisciplinary}</strong>
                              </span>
                              <span className="bg-emerald-100/70 p-2 rounded-lg text-emerald-800">
                                🌿 SEA : <strong>{importStats.sea}</strong>
                              </span>
                              <span className="bg-emerald-100/70 p-2 rounded-lg text-emerald-800">
                                👥 Enseignants : <strong>{importStats.users}</strong>
                              </span>
                              <span className="bg-emerald-100/70 p-2 rounded-lg text-emerald-800">
                                📝 Examens : <strong>{importStats.exams}</strong>
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {importStatus === 'error' && (
                    <div className="mt-4 bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-start gap-2.5">
                      <AlertCircle size={18} className="text-red-500 flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Erreur de restauration</p>
                        <p className="text-xs mt-0.5">{importMessage}</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Instructions */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 text-xs text-slate-600 space-y-2">
                  <h4 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                    <FileSpreadsheet size={15} className="text-slate-700" /> Structure du fichier de sauvegarde Excel
                  </h4>
                  <p>
                    Le fichier <code>.xlsx</code> généré comprend plusieurs feuilles structurées avec les métadonnées complètes et la charge utile brute :
                  </p>
                  <ul className="list-disc list-inside space-y-1 text-slate-600 pl-2">
                    <li><strong>Unités PEI</strong> : Titres, matières, niveaux de classes, enseignants, concepts clés, contextes mondiaux, énoncés, questions, objectifs, ATL, évaluations et critères.</li>
                    <li><strong>Interdisciplinaire</strong> : Titres, matières impliquées, intégration conceptuelle et déroulement.</li>
                    <li><strong>SEA (Service et Action)</strong> : Résultats d'apprentissage, étapes, objectifs et réflexions.</li>
                    <li><strong>Enseignants & Rôles</strong> : Liste des comptes enseignants, matières assignées et statuts d'accès.</li>
                    <li><strong>Examens & Évaluations Critériées</strong> : Questions, barèmes, critères et points.</li>
                  </ul>
                </div>
              </div>
            )}

          </div>
        </div>
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Sub-component: RequestCard
// ─────────────────────────────────────────────────────────────────────────────

interface RequestCardProps {
  request: ModificationRequest;
  onApprove: (note: string) => void;
  onReject: (note: string) => void;
}

const RequestCard: React.FC<RequestCardProps> = ({ request, onApprove, onReject }) => {
  const [showNote, setShowNote] = useState(false);
  const [note, setNote] = useState('');
  const [action, setAction] = useState<'approve' | 'reject' | null>(null);

  const handleConfirm = () => {
    if (action === 'approve') onApprove(note);
    else if (action === 'reject') onReject(note);
    setShowNote(false);
    setNote('');
    setAction(null);
  };

  const typeConfig: Record<string, { label: string; cls: string }> = {
    creation: { label: '➕ Ajout d\'unité', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
    modification: { label: '✏️ Modification d\'unité', cls: 'bg-blue-100 text-blue-800 border-blue-200' },
    deletion: { label: '🗑️ Suppression d\'unité', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
  };
  const reqType = typeConfig[request.requestType || 'modification'] || typeConfig.modification;

  return (
    <div className={`bg-white border rounded-xl p-4 shadow-sm ${
      request.status === 'pending' ? 'border-yellow-200' :
      request.status === 'approved' ? 'border-green-200' :
      request.status === 'rejected' ? 'border-red-200' : 'border-slate-200'
    }`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="font-semibold text-slate-800 text-sm">{request.teacherDisplayName}</span>
            <span className="text-slate-400 text-xs">·</span>
            <span className="text-xs text-indigo-600 font-medium">{request.subject}</span>
            {request.grade && <><span className="text-slate-400 text-xs">·</span><span className="text-xs text-slate-500">{request.grade}</span></>}
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${reqType.cls}`}>
              {reqType.label}
            </span>
            <StatusBadgeLocal status={request.status} />
          </div>
          <p className="text-sm font-medium text-slate-700 mb-1">
            📄 {request.unitTitle}
          </p>
          <p className="text-xs text-slate-500">{request.description}</p>
          <p className="text-xs text-slate-400 mt-1">{new Date(request.createdAt).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
          {request.adminNote && (
            <p className="text-xs text-slate-600 mt-1 italic bg-slate-50 rounded p-1.5 border border-slate-200">
              📝 Note : {request.adminNote}
            </p>
          )}
        </div>

        {request.status === 'pending' && (
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              onClick={() => { setAction('approve'); setShowNote(true); }}
              className="flex items-center gap-1 px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded-lg text-xs font-semibold transition"
              title="Accepter et conserver cette modification"
            >
              <CheckCircle size={12} /> Accepter
            </button>
            <button
              onClick={() => { setAction('reject'); setShowNote(true); }}
              className="flex items-center gap-1 px-3 py-1.5 bg-red-500 hover:bg-red-600 text-white rounded-lg text-xs font-semibold transition"
              title="Refuser et annuler automatiquement cette modification"
            >
              <XCircle size={12} /> Refuser &amp; Annuler
            </button>
          </div>
        )}
      </div>

      {showNote && (
        <div className="mt-3 pt-3 border-t border-slate-100">
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Note pour l'enseignant (optionnel)
          </label>
          <input
            type="text"
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder={
              action === 'approve'
                ? 'Ex: Modification validée par l\'administration'
                : 'Ex: Modification annulée — l\'état précédent de l\'unité a été restauré'
            }
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm mb-2 focus:ring-2 focus:ring-indigo-300 outline-none"
          />
          <div className="flex gap-2">
            <button
              onClick={handleConfirm}
              className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold text-white transition ${
                action === 'approve' ? 'bg-green-600 hover:bg-green-700' : 'bg-red-500 hover:bg-red-600'
              }`}
            >
              {action === 'approve' ? (
                <><CheckCircle size={12} /> Confirmer l'acceptation</>
              ) : (
                <><XCircle size={12} /> Confirmer le refus et annuler la modification</>
              )}
            </button>
            <button
              onClick={() => { setShowNote(false); setNote(''); setAction(null); }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200 transition"
            >
              Fermer
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

function StatusBadgeLocal({ status }: { status: string }) {
  const config: Record<string, { cls: string; label: string }> = {
    pending: { cls: 'bg-yellow-100 text-yellow-800 border-yellow-200', label: '⏳ Appliquée (En attente validation)' },
    approved: { cls: 'bg-green-100 text-green-800 border-green-200', label: '✅ Acceptée' },
    rejected: { cls: 'bg-red-100 text-red-800 border-red-200', label: '↩️ Refusée & Annulée' },
    completed: { cls: 'bg-blue-100 text-blue-800 border-blue-200', label: '✔️ Terminée' },
  };
  const c = config[status] || config.pending;
  return <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${c.cls}`}>{c.label}</span>;
}

export default AdminPanel;
