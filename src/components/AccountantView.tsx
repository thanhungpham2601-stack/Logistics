import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { DatePicker } from 'antd';
import dayjs from 'dayjs';
import {
  Printer, Download, Plus,
  Trash2, Edit,
  TrendingUp, Search, X,
  Loader2, ChevronLeft, ChevronRight, AlertTriangle
} from 'lucide-react';
import { JobEntry, Driver, ContainerSize, OperationType, UserRole } from '../types';
import { formatDateTime, formatDateOnly, stripDiacritics, getShiftUtcRange, getWorkDayRangeUtc, isJobInUtcRange, getShiftDateStr, todayVN, getAutoShift, addDaysToDateStr, cleanContainerNo, cleanPastedContainerNo, formatJobNotesDisplay, findDuplicateJob } from '../utils';
import { ContainerSizeRow, OperationRateRow, OperationTypeRow, ReconciliationReportType, ReportReconciliationRow } from '../lib/supabaseTypes';
import { Account, ConfigLists, fetchJobs, fetchJobsPage, fetchReconciliations, upsertReconciliation } from '../lib/api';
import { exportShiftReportToExcel } from '../lib/exportExcel';
import { SummaryColumnBlock, SummaryRowGroup } from '../lib/reportMatrix';
import AccountingReportPanel from './AccountingReportPanel';
import AdminSettingsView from './AdminSettingsView';
import OperationSummaryReport from './OperationSummaryReport';
import DriverProductionReport from './DriverProductionReport';
import SearchableSelect from './SearchableSelect';
import DateRangePicker from './DateRangePicker';
import DashboardOverview from './DashboardOverview';
import ManagementLayout, { MANAGEMENT_PAGES, ManagementPage, ManagementPageHeading } from './ManagementLayout';

interface AccountantViewProps {
  jobs: JobEntry[];
  drivers: Driver[];
  rates: OperationRateRow[];
  shippingLines: string[];
  sizes: ContainerSizeRow[];
  operations: OperationTypeRow[];
  fullName: string;
  isAdmin: boolean;
  onAddJob: (job: JobEntry) => Promise<void>;
  onUpdateJob: (job: JobEntry) => Promise<void>;
  onDeleteJob: (jobId: string) => Promise<void>;
  onLogout: () => void;
  // Admin settings (only rendered when isAdmin)
  accounts: Account[];
  configLists: ConfigLists;
  onCreateAccount: (input: { username: string; fullName: string; role: UserRole; phone?: string; licenseNumber?: string; email?: string }) => Promise<Account>;
  onToggleAccountActive: (id: string, isActive: boolean) => Promise<void>;
  onDeleteAccount: (id: string) => Promise<void>;
  onUpdateAccountEmail: (id: string, email: string) => Promise<void>;
  onSetDriverPin: (accountId: string, pin: string) => Promise<void>;
  onAddShippingLine: (code: string, name: string) => Promise<void>;
  onToggleShippingLine: (code: string, isActive: boolean) => Promise<void>;
  onAddContainerSize: (code: string, label: string) => Promise<void>;
  onToggleContainerSize: (code: string, isActive: boolean) => Promise<void>;
  onToggleOperationType: (code: string, isActive: boolean) => Promise<void>;
  onAddOperationType: (code: string, label: string) => Promise<void>;
  onAddDaoChuyenSubtype: (code: string, label: string) => Promise<void>;
  onToggleDaoChuyenSubtype: (code: string, isActive: boolean) => Promise<void>;
  onAddDaoChuyenNote: (code: string, label: string, subtypeCode: string) => Promise<void>;
  onToggleDaoChuyenNote: (code: string, isActive: boolean) => Promise<void>;
  onAddEquipmentType: (code: string, label: string) => Promise<void>;
  onToggleEquipmentType: (code: string, isActive: boolean) => Promise<void>;
  onAddContainerType: (code: string, label: string) => Promise<void>;
  onToggleContainerType: (code: string, isActive: boolean) => Promise<void>;
  onAddNotePreset: (label: string) => Promise<void>;
  onToggleNotePreset: (id: string, isActive: boolean) => Promise<void>;
  onDeleteNotePreset: (id: string) => Promise<void>;
}

function StatCard({ label, value, color, icon }: { label: string; value: number; color: string; icon: React.ReactNode }) {
  return (
    <div className="management-panel management-stat-card">
      <div>
        <span className="management-stat-label">{label}</span>
        <span className="management-stat-value">
          {value} <span>công</span>
        </span>
      </div>
      <div
        className="management-stat-icon"
        style={{ backgroundColor: `color-mix(in srgb, ${color} 12%, white)`, color }}
      >
        {icon}
      </div>
    </div>
  );
}

export default function AccountantView({
  jobs,
  drivers,
  rates,
  shippingLines,
  sizes,
  operations,
  fullName,
  isAdmin,
  onAddJob,
  onUpdateJob,
  onDeleteJob,
  onLogout,
  accounts,
  configLists,
  onCreateAccount,
  onToggleAccountActive,
  onDeleteAccount,
  onUpdateAccountEmail,
  onSetDriverPin,
  onAddShippingLine,
  onToggleShippingLine,
  onAddContainerSize,
  onToggleContainerSize,
  onToggleOperationType,
  onAddOperationType,
  onAddDaoChuyenSubtype,
  onToggleDaoChuyenSubtype,
  onAddDaoChuyenNote,
  onToggleDaoChuyenNote,
  onAddEquipmentType,
  onToggleEquipmentType,
  onAddContainerType,
  onToggleContainerType,
  onAddNotePreset,
  onToggleNotePreset,
  onDeleteNotePreset
}: AccountantViewProps) {
  const { pathname } = useLocation();
  const normalizedPath = pathname.replace(/\/+$/, '');
  const urlTab = (Object.keys(MANAGEMENT_PAGES) as ManagementPage[])
    .find((page) => normalizedPath === MANAGEMENT_PAGES[page].path)
    ?? (normalizedPath === '/accountant/settings' ? 'settings_users' : 'overview');
  const isSettingsTab = urlTab === 'settings_users' || urlTab === 'settings_master';
  const activeTab = isSettingsTab && !isAdmin ? 'overview' : urlTab;

  // Mỗi tab giữ ô tìm kiếm riêng - gõ tìm kiếm ở báo cáo này không được ảnh hưởng đến báo cáo khác.
  const [searchQueries, setSearchQueries] = useState<Record<ManagementPage, string>>({
    overview: '',
    dashboard: '',
    report: '',
    driver: '',
    nang_ha: '',
    dao_chuyen: '',
    settings_users: '',
    settings_master: '',
  });
  const searchQuery = searchQueries[activeTab];
  const setSearchQuery = (value: string) => setSearchQueries((prev) => ({ ...prev, [activeTab]: value }));

  // Mỗi tab giữ bộ lọc ngày/ca/tài xế riêng - đổi bộ lọc ở báo cáo này không được ảnh hưởng đến
  // báo cáo khác (trước đây dùng chung 1 bộ lọc nên đổi tài xế/ngày/ca ở 1 báo cáo là 3 báo cáo
  // tổng hợp còn lại cũng đổi theo, gây nhầm lẫn).
  interface TabFilterState {
    date: string;
    toDate: string;
    shift: 'day' | 'night';
    driver: string;
  }
  const makeDefaultFilters = (): TabFilterState => ({
    date: todayVN(),
    toDate: todayVN(),
    shift: 'night',
    driver: 'all',
  });
  const [tabFilters, setTabFilters] = useState<Record<ManagementPage, TabFilterState>>({
    overview: makeDefaultFilters(),
    dashboard: makeDefaultFilters(),
    report: makeDefaultFilters(),
    driver: makeDefaultFilters(),
    nang_ha: makeDefaultFilters(),
    dao_chuyen: makeDefaultFilters(),
    settings_users: makeDefaultFilters(),
    settings_master: makeDefaultFilters(),
  });
  const currentFilters = tabFilters[activeTab];
  const filterDate = currentFilters.date;
  const filterToDate = currentFilters.toDate;
  const filterShift = currentFilters.shift;
  const filterDriver = currentFilters.driver;
  const setFilterDate = (value: string) =>
    setTabFilters((prev) => ({ ...prev, [activeTab]: { ...prev[activeTab], date: value } }));
  const setFilterToDate = (value: string) =>
    setTabFilters((prev) => ({ ...prev, [activeTab]: { ...prev[activeTab], toDate: value } }));
  const setFilterShift = (value: 'day' | 'night') =>
    setTabFilters((prev) => ({ ...prev, [activeTab]: { ...prev[activeTab], shift: value } }));
  const setFilterDriver = (value: string) =>
    setTabFilters((prev) => ({ ...prev, [activeTab]: { ...prev[activeTab], driver: value } }));

  const isRangeMode = filterToDate !== filterDate;
  const driverOptions = [{ value: 'all', label: 'Tất cả lái xe' }, ...drivers.map((d) => ({ value: d.id, label: d.name }))];

  // Create / Edit entry modal state
  const [showModal, setShowModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);

  // Loading states cho thao tác thêm/sửa/xoá - chặn thao tác khác khi chưa xong
  const [isSavingJob, setIsSavingJob] = useState(false);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);
  const isMutating = isSavingJob || deletingJobId !== null;

  // Form states
  const [formContainerNo, setFormContainerNo] = useState('');
  const [formDriverId, setFormDriverId] = useState('');
  const [formLine, setFormLine] = useState('');
  const [formSize, setFormSize] = useState<ContainerSize>('');
  const [formOperation, setFormOperation] = useState<OperationType>('nang_khach_hang');
  const [formCargoStatus, setFormCargoStatus] = useState<'rong' | 'hang'>('rong');
  const [formDaoChuyenNoteCode, setFormDaoChuyenNoteCode] = useState<string>('');
  const [formEquipment, setFormEquipment] = useState<string>('');
  const [formContainerType, setFormContainerType] = useState<string>('');
  const [formNotes, setFormNotes] = useState('');
  const [formTime, setFormTime] = useState('');
  const [formErrorWarning, setFormErrorWarning] = useState<string | null>(null);

  // Cảnh báo tự tắt sau vài giây, không giữ mãi trên màn hình.
  useEffect(() => {
    if (!formErrorWarning) return;
    const timer = setTimeout(() => setFormErrorWarning(null), 5000);
    return () => clearTimeout(timer);
  }, [formErrorWarning]);

  // Khoảng UTC tương ứng với bộ lọc ngày/ca đang chọn của tab hiện tại - dùng để tải đúng dữ liệu
  // cần thiết trực tiếp từ Supabase (xem "scopedJobs" bên dưới) thay vì lọc lại 1 mảng khổng lồ.
  // Chế độ khoảng ngày (isRangeMode) lấy TRỌN NGÀY LÀM VIỆC 7h-7h (7h sáng ngày đầu đến 7h sáng
  // ngày SAU ngày cuối) - tức trọn cả ca ngày lẫn ca đêm của ngày cuối, không neo theo nửa đêm 00h
  // (nếu neo 00h/23:59 sẽ cắt đứt mất đuôi ca đêm ngày cuối, vì ca đêm "ngày X" chạy tới tận 7h
  // sáng ngày X+1). Chế độ Ca ngày/đêm (1 ngày) vẫn giữ nguyên khung giờ cố định của ca.
  const activeRange = isRangeMode
    ? getWorkDayRangeUtc(filterDate, filterToDate)
    : getShiftUtcRange(filterDate, filterShift);

  // Apply filters - tách riêng thành hàm để dùng lại được cho dữ liệu vừa tải mới (vd trước khi
  // xuất Excel, xem applyFilters(freshJobs) ở handleExportExcel), không chỉ cho "jobs" đang có sẵn.
  const applyFilters = (list: JobEntry[]) =>
    list
      .filter(job => {
        // 1. Filter by Driver
        if (filterDriver !== 'all' && job.driverId !== filterDriver) return false;

        // 2. Filter by Date/time - "activeRange" đã gói gọn cả 2 chế độ (khoảng ngày-giờ hoặc ca
        // ngày/đêm) thành 1 cặp mốc UTC, nên chỉ cần so sánh 1 lần duy nhất ở đây.
        if (!isJobInUtcRange(job.timestamp, activeRange.from, activeRange.to)) return false;

        // 3. Filter by Search Query (container no, line, notes) - không phân biệt dấu
        if (searchQuery) {
          const query = stripDiacritics(searchQuery);
          const matchesContainer = stripDiacritics(job.containerNo).includes(query);
          const matchesLine = stripDiacritics(job.line).includes(query);
          const matchesNotes = job.notes ? stripDiacritics(job.notes).includes(query) : false;
          const matchesDriver = stripDiacritics(job.driverName).includes(query);
          if (!matchesContainer && !matchesLine && !matchesNotes && !matchesDriver) return false;
        }

        return true;
      })
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()); // Ascending order like the sheet

  // ===================== Dữ liệu cho các báo cáo tổng hợp =====================
  // Dòng "Tổng cộng" và các báo cáo tổng hợp (Danh Sách Sản Lượng, Kế Toán, Theo Tài Xế, Nâng/Hạ,
  // Đảo Chuyển) đều tính từ "scopedJobs" - tải TRỰC TIẾP từ Supabase đúng khoảng ngày/ca + tài xế
  // đang chọn, mỗi khi đổi bộ lọc hoặc chuyển vào 1 trong các tab này. KHÔNG dựa vào "jobs" (mảng
  // dùng chung của cả app, giờ mặc định chỉ giữ dữ liệu hôm nay) - nhờ vậy vừa tránh phải tải cả
  // lịch sử job_entries, vừa luôn thấy ngay lượt chấm công mới nhất (kể cả từ tài xế/thiết bị khác)
  // mỗi lần xem lại 1 báo cáo, mà không cần polling/nền chạy liên tục.
  const REPORT_TABS: readonly ManagementPage[] = ['dashboard', 'report', 'driver', 'nang_ha', 'dao_chuyen'];
  const [scopedJobs, setScopedJobs] = useState<JobEntry[]>([]);
  const [scopedLoading, setScopedLoading] = useState(false);

  useEffect(() => {
    if (!REPORT_TABS.includes(activeTab)) return;
    let cancelled = false;
    setScopedLoading(true);
    fetchJobs({ from: activeRange.from, to: activeRange.to, driverId: filterDriver !== 'all' ? filterDriver : undefined })
      .then((data) => {
        if (!cancelled) setScopedJobs(data);
      })
      .finally(() => {
        if (!cancelled) setScopedLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // "jobs" nằm trong deps để làm mới ngay sau khi CHÍNH phiên này thêm/sửa/xoá 1 lượt (App.tsx vá
    // "jobs" cục bộ ngay khi đó), không cần đợi đổi tab/bộ lọc mới thấy cập nhật.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, activeRange.from, activeRange.to, filterDriver, jobs]);

  const filteredJobs = applyFilters(scopedJobs);

  // ===================== Phân trang Danh Sách Sản Lượng (20 dòng/trang) =====================
  // Khi KHÔNG có từ khoá tìm kiếm: gọi API tải đúng 1 trang (.range) mỗi khi đổi trang/bộ lọc.
  // Khi CÓ từ khoá tìm kiếm: filteredJobs (đã lọc theo search không phân biệt dấu ở client)
  // đóng vai trò tập kết quả, phân trang ngay trên tập đó - tránh phải đẩy logic tìm kiếm
  // không phân biệt dấu xuống SQL.
  const DASHBOARD_PAGE_SIZE = 20;
  const [dashboardPage, setDashboardPage] = useState(0);
  const [pagedJobs, setPagedJobs] = useState<JobEntry[]>([]);
  const [pagedTotal, setPagedTotal] = useState(0);
  const [pagedLoading, setPagedLoading] = useState(false);

  useEffect(() => {
    setDashboardPage(0);
  }, [filterDate, filterToDate, filterShift, filterDriver, searchQuery, activeTab]);

  useEffect(() => {
    if (activeTab !== 'dashboard' || searchQuery) return;
    let cancelled = false;
    setPagedLoading(true);
    fetchJobsPage({ from: activeRange.from, to: activeRange.to, driverId: filterDriver, page: dashboardPage, pageSize: DASHBOARD_PAGE_SIZE })
      .then((res) => {
        if (cancelled) return;
        setPagedJobs(res.jobs);
        setPagedTotal(res.total);
        const maxPage = Math.max(0, Math.ceil(res.total / DASHBOARD_PAGE_SIZE) - 1);
        if (dashboardPage > maxPage) setDashboardPage(maxPage);
      })
      .finally(() => {
        if (!cancelled) setPagedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, searchQuery, isRangeMode, filterDate, filterToDate, filterShift, filterDriver, dashboardPage, jobs]);

  const dashboardRows = searchQuery
    ? filteredJobs.slice(dashboardPage * DASHBOARD_PAGE_SIZE, dashboardPage * DASHBOARD_PAGE_SIZE + DASHBOARD_PAGE_SIZE)
    : pagedJobs;
  const dashboardTotal = searchQuery ? filteredJobs.length : pagedTotal;
  const dashboardTotalPages = Math.max(1, Math.ceil(dashboardTotal / DASHBOARD_PAGE_SIZE));

  // Total container count
  const totalCount = filteredJobs.length;
  const count20s = filteredJobs.filter(j => j.size.startsWith('20')).length;
  const count40s = filteredJobs.filter(j => j.size.startsWith('40')).length;
  const count45s = filteredJobs.filter(j => j.size.startsWith('45')).length;

  const handleOpenAddModal = () => {
    setIsEditing(false);
    setFormContainerNo('');
    setFormDriverId(filterDriver !== 'all' ? filterDriver : (drivers[0]?.id ?? ''));
    setFormLine(shippingLines[0] ?? '');
    setFormSize(sizes[0]?.code ?? '');
    setFormOperation(operations[0]?.code ?? 'nang_khach_hang');
    setFormCargoStatus('rong');
    setFormDaoChuyenNoteCode(configLists.daoChuyenNotes[0]?.code ?? '');
    setFormEquipment(configLists.equipmentTypes[0]?.code ?? '');
    setFormContainerType(configLists.containerTypes[0]?.code ?? '');
    setFormNotes('');
    setFormErrorWarning(null);

    // Set default current date/time in local timezone for datetime-local input
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    setFormTime(now.toISOString().slice(0, 16));

    setShowModal(true);
  };

  const handleOpenEditModal = (job: JobEntry) => {
    setIsEditing(true);
    setFormErrorWarning(null);
    setEditingJobId(job.id);
    setFormContainerNo(job.containerNo);
    setFormDriverId(job.driverId);
    setFormLine(job.line);
    setFormSize(job.size);
    setFormOperation(job.operation);
    setFormCargoStatus(job.cargoStatus);
    setFormDaoChuyenNoteCode(
      configLists.daoChuyenNotes.find((n) => n.label === job.notes)?.code
        ?? configLists.daoChuyenNotes.find((n) => n.subtype_code === job.subType)?.code
        ?? configLists.daoChuyenNotes[0]?.code
        ?? ''
    );
    setFormEquipment(job.equipment ?? configLists.equipmentTypes[0]?.code ?? '');
    setFormContainerType(job.containerType ?? configLists.containerTypes[0]?.code ?? '');
    setFormNotes(job.notes || '');

    // Format timestamp for datetime-local
    const jobDate = new Date(job.timestamp);
    jobDate.setMinutes(jobDate.getMinutes() - jobDate.getTimezoneOffset());
    setFormTime(jobDate.toISOString().slice(0, 16));

    setShowModal(true);
  };

  const handleSaveJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formContainerNo.trim() || isMutating) return;

    const selectedDriverObj = drivers.find(d => d.id === formDriverId) || drivers[0];
    const selectedDaoChuyenNote = configLists.daoChuyenNotes.find((n) => n.code === formDaoChuyenNoteCode);

    const jobData: JobEntry = {
      id: isEditing && editingJobId ? editingJobId : 'job-' + Date.now(),
      driverId: formDriverId,
      driverName: selectedDriverObj.name,
      timestamp: new Date(formTime).toISOString(),
      // Ca làm việc tự suy ra từ thời gian thực hiện - không cho chọn tay riêng để tránh lệch
      // (vd: chọn "ca ngày" nhưng thời gian ghi lại là ban đêm).
      shift: getAutoShift(new Date(formTime)),
      containerNo: cleanContainerNo(formContainerNo),
      line: formLine,
      size: formSize,
      operation: formOperation,
      cargoStatus: formCargoStatus,
      subType: formOperation === 'dao_chuyen' ? selectedDaoChuyenNote?.subtype_code : undefined,
      equipment: formEquipment || undefined,
      containerType: formContainerType || undefined,
      notes: formOperation === 'dao_chuyen' ? (selectedDaoChuyenNote?.label ?? '') : formNotes.trim()
    };

    setIsSavingJob(true);
    try {
      // Chặn trùng lượt: cùng tài xế + cùng ca + cùng container + cùng tác nghiệp. Khác ca thì
      // không tính trùng. Tải lại đúng ca của lượt đang lưu trực tiếp từ server để kiểm tra - "jobs"
      // trong bộ nhớ giờ chỉ còn giữ đúng khoảng ngày/ca đang xem trên báo cáo, có thể không phải
      // đúng ca của lượt đang thêm/sửa (vd form mặc định giờ hiện tại nhưng đang xem báo cáo ngày khác).
      const dupRange = getShiftUtcRange(getShiftDateStr(jobData.timestamp), jobData.shift);
      const recentJobs = await fetchJobs(dupRange);
      const duplicate = findDuplicateJob(
        recentJobs,
        { driverId: jobData.driverId, containerNo: jobData.containerNo, operation: jobData.operation, notes: jobData.notes, timestamp: jobData.timestamp },
        isEditing ? editingJobId ?? undefined : undefined
      );
      if (duplicate) {
        const opLabel = operations.find((o) => o.code === jobData.operation)?.label ?? jobData.operation;
        setFormErrorWarning(
          `Đã có 1 lượt "${opLabel}" cho container ${jobData.containerNo} của ${jobData.driverName} trong ca này (lúc ${formatDateTime(duplicate.timestamp)}) - không thể lưu trùng.`
        );
        return;
      }
      setFormErrorWarning(null);

      if (isEditing) {
        await onUpdateJob(jobData);
      } else {
        await onAddJob(jobData);
      }
      setShowModal(false);
    } finally {
      setIsSavingJob(false);
    }
  };

  // Helper to count specific operation & size
  const getSubColumnTotal = (op: OperationType, size: ContainerSize) => {
    return filteredJobs.filter(j => j.operation === op && j.size === size).length;
  };

  // Calculate Shift Subtitle
  const getShiftSubtitle = () => {
    const formattedDate = formatDateOnly(filterDate);

    if (isRangeMode) {
      // Khoảng ngày luôn lấy trọn 7h sáng ngày đầu đến 7h sáng ngày SAU ngày cuối (trọn cả ca
      // ngày lẫn ca đêm của ngày cuối) - xem lý do ở "activeRange" phía trên.
      const formattedNextToDate = formatDateOnly(`${addDaysToDateStr(filterToDate, 1)}T12:00:00Z`);
      return `Từ 07:00 ngày ${formattedDate} đến 07:00 ngày ${formattedNextToDate}`;
    }

    // Ca đêm bắt đầu tối filterDate, kết thúc sáng ngày kế tiếp.
    // Neo vào 12:00 UTC (= 19:00 giờ VN) để cộng ngày an toàn, tránh lệch múi giờ.
    const nextDateObj = new Date(`${filterDate}T12:00:00Z`);
    nextDateObj.setUTCDate(nextDateObj.getUTCDate() + 1);
    const formattedNextDate = formatDateOnly(nextDateObj.toISOString());

    if (filterShift === 'night') {
      return `Ca đêm 19:00 ${formattedDate} - 07:00 ${formattedNextDate}`;
    }
    return `Ca ngày 07:00 ${formattedDate} - 19:00 ${formattedDate}`;
  };

  const getSelectedDriverName = () => {
    if (filterDriver === 'all') return 'Tất cả tài xế';
    return drivers.find(d => d.id === filterDriver)?.name || '';
  };

  // Export Excel (.xlsx) - \u0111\u1ECBnh d\u1EA1ng gi\u1ED1ng h\u1EC7t b\u1EA3ng hi\u1EC3n th\u1ECB tr\u00EAn web
  const [isExporting, setIsExporting] = useState(false);
  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      // T\u1EA3i m\u1EDBi \u0111\u00FAng kho\u1EA3ng ng\u00E0y/ca \u0111ang ch\u1ECDn ngay tr\u01B0\u1EDBc khi xu\u1EA5t (kh\u00F4ng ph\u1EA3i c\u1EA3 l\u1ECBch s\u1EED) - file
      // t\u1EA3i v\u1EC1 ph\u1EA3i lu\u00F4n kh\u1EDBp d\u1EEF li\u1EC7u m\u1EDBi nh\u1EA5t tr\u00EAn server t\u1EA1i th\u1EDDi \u0111i\u1EC3m xu\u1EA5t (b\u00E1o c\u00E1o ch\u00EDnh th\u1EE9c
      // \u0111\u1EC3 in/k\u00FD), kh\u00F4ng d\u1EF1a v\u00E0o "jobs" c\u00F3 s\u1EB5n trong b\u1ED9 nh\u1EDB v\u1ED1n ch\u1EC9 \u0111\u01B0\u1EE3c v\u00E1 c\u1EE5c b\u1ED9, c\u00F3 th\u1EC3 ch\u01B0a
      // th\u1EA5y l\u01B0\u1EE3t ch\u1EA5m c\u00F4ng t\u1EEB thi\u1EBFt b\u1ECB kh\u00E1c.
      const freshJobs = await fetchJobs(activeRange);
      await exportShiftReportToExcel({
        jobs: applyFilters(freshJobs),
        sizes,
        operations,
        subtitle: getShiftSubtitle(),
        driverLabel: getSelectedDriverName(),
        filenamePrefix: `Bao_Cao_Ca_${filterDate}_${isRangeMode ? filterToDate : filterShift}`,
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  // ===================== Báo cáo tổng hợp Nâng/Hạ & Đảo chuyển =====================
  const periodFrom = filterDate;
  const periodTo = isRangeMode ? filterToDate : filterDate;

  const [reconciliations, setReconciliations] = useState<ReportReconciliationRow[]>([]);
  useEffect(() => {
    if (activeTab !== 'nang_ha' && activeTab !== 'dao_chuyen') return;
    // Xoá ngay dữ liệu đối soát cũ trước khi fetch - tránh thoáng hiện nhầm số của report
    // khác (hoặc kỳ báo cáo khác) trong lúc chờ query mới trả về.
    setReconciliations([]);
    let cancelled = false;
    fetchReconciliations(activeTab, periodFrom, periodTo).then((data) => {
      if (!cancelled) setReconciliations(data);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, periodFrom, periodTo]);

  const handleSaveReconciliation = async (lineCode: string, confirmedQty: number | null) => {
    const reportType = activeTab as ReconciliationReportType;
    await upsertReconciliation({ reportType, lineCode, periodFrom, periodTo, confirmedQty });
    setReconciliations(await fetchReconciliations(reportType, periodFrom, periodTo));
  };

  const nangHaRowGroups: SummaryRowGroup[] = [
    { key: 'ha', label: 'HẠ', matches: (j) => j.operation === 'ha_khach_hang' },
    { key: 'nang', label: 'NÂNG', matches: (j) => j.operation === 'nang_khach_hang' },
    { key: 'xuat_nhap', label: 'XUẤT TÀU/NHẬP TÀU', matches: (j) => j.operation === 'xuat_tau' || j.operation === 'nhap_tau' },
  ];
  const nangHaBlocks: SummaryColumnBlock[] = [{ key: 'all', label: '' }];

  const daoChuyenSubtypesActive = configLists.daoChuyenSubtypes.filter((s) => s.is_active);
  const hasUnclassifiedDaoChuyen = filteredJobs.some((j) => j.operation === 'dao_chuyen' && !j.subType);
  const daoChuyenRowGroups: SummaryRowGroup[] = [
    ...daoChuyenSubtypesActive.map((st) => ({
      key: st.code,
      label: st.label,
      matches: (j: JobEntry) => j.operation === 'dao_chuyen' && j.subType === st.code,
    })),
    ...(hasUnclassifiedDaoChuyen
      ? [{ key: 'unclassified', label: 'Chưa phân loại', matches: (j: JobEntry) => j.operation === 'dao_chuyen' && !j.subType }]
      : []),
  ];
  const daoChuyenBlocks: SummaryColumnBlock[] = [
    { key: 'rong', label: 'Container rỗng', cargoStatus: 'rong' },
    { key: 'hang', label: 'Container hàng', cargoStatus: 'hang' },
  ];

  // Ô "Tìm kiếm nhanh" cũng lọc luôn danh sách hãng tàu/tài xế hiển thị trên các báo cáo
  // tổng hợp - nếu chỉ lọc jobs thì các dòng hãng tàu/tài xế không khớp vẫn hiện ra (rỗng số liệu),
  // gây cảm giác "tìm kiếm không có tác dụng".
  // Một dòng (hãng tàu/tài xế) được giữ lại nếu: tự nó khớp từ khoá, HOẶC nó có ít nhất 1 lượt
  // chấm công nằm trong filteredJobs (vì searchQuery đã tìm rộng theo container/hãng tàu/ghi
  // chú/tên tài xế ở filteredJobs - ví dụ gõ "MSK" phải vẫn hiện tài xế có lượt chở hãng MSK).
  const searchTerm = stripDiacritics(searchQuery);
  const lineCodesInFilteredJobs = new Set(filteredJobs.map((j) => j.line));
  const driverIdsInFilteredJobs = new Set(filteredJobs.map((j) => j.driverId));
  const reportLines = searchTerm
    ? shippingLines.filter((l) => lineCodesInFilteredJobs.has(l) || stripDiacritics(l).includes(searchTerm))
    : shippingLines;
  const reportDrivers = drivers.filter(
    (d) =>
      (filterDriver === 'all' || d.id === filterDriver) &&
      (!searchTerm || driverIdsInFilteredJobs.has(d.id) || stripDiacritics(d.name).includes(searchTerm))
  );

  const showProductionActions = activeTab === 'dashboard' || activeTab === 'report';
  const section = isSettingsTab ? 'Thiết lập hệ thống' : activeTab === 'dashboard' ? 'Vận hành' : 'Báo cáo';

  return (
    <ManagementLayout activePage={activeTab} fullName={fullName} isAdmin={isAdmin} onLogout={onLogout}>
      {activeTab !== 'overview' && (
        <ManagementPageHeading
          title={MANAGEMENT_PAGES[activeTab].label}
          section={section}
          actions={showProductionActions && (
            <>
              <button type="button" onClick={handlePrint} className="management-button">
                <Printer size={16} />
                In báo cáo
              </button>
              <button type="button" onClick={handleExportExcel} disabled={isExporting} className="management-button">
                {isExporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                {isExporting ? 'Đang tạo file...' : 'Tải Excel'}
              </button>
              <button type="button" onClick={handleOpenAddModal} disabled={isMutating} className="management-button management-button-primary">
                <Plus size={17} />
                Thêm lượt mới
              </button>
            </>
          )}
        />
      )}

      {showProductionActions && (
        <div className="management-kpis no-print">
          <StatCard label="Tổng sản lượng ca" value={totalCount} color="var(--theme-primary)" icon={<TrendingUp size={20} />} />
          <StatCard label="Sản lượng size 20" value={count20s} color="#087f70" icon="20'" />
          <StatCard label="Sản lượng size 40" value={count40s} color="#6848c7" icon="40'" />
          <StatCard label="Sản lượng size 45" value={count45s} color="#a85808" icon="45'" />
        </div>
      )}

      {/* 2. Filters bar - trang Tổng Quan tự quản lý khoảng ngày riêng (xem xu hướng nhiều ngày,
          không phải lọc theo 1 ca), nên không dùng chung bộ lọc ca/ngày/tài xế ở đây. */}
      {activeTab !== 'settings_users' && activeTab !== 'settings_master' && activeTab !== 'overview' && (
      <div className="management-panel management-filters no-print">
        {/* Date Range Filter - chỉ chọn ngày, không chọn giờ. Khi khác ngày (isRangeMode), khoảng
            lọc tự động lấy trọn 7h sáng ngày đầu đến 7h sáng ngày SAU ngày cuối (xem "activeRange"
            phía trên) để không bao giờ cắt đứt đuôi ca đêm của ngày cuối. */}
        <DateRangePicker
          from={filterDate}
          to={filterToDate}
          onChange={(newFrom, newTo) => {
            setFilterDate(newFrom);
            setFilterToDate(newTo);
          }}
        />

        {/* Shift Filter - chỉ áp dụng khi xem đúng 1 ngày */}
        <div className="management-shift-filter" aria-label="Ca làm việc" role="group">
          <button
            type="button"
            onClick={() => setFilterShift('night')}
            disabled={isRangeMode}
            aria-pressed={filterShift === 'night'}
          >
            Ca đêm (19h - 7h)
          </button>
          <button
            type="button"
            onClick={() => setFilterShift('day')}
            disabled={isRangeMode}
            aria-pressed={filterShift === 'day'}
          >
            Ca ngày (7h - 19h)
          </button>
        </div>

        {/* Driver Filter with search */}
        <SearchableSelect
          options={driverOptions}
          value={filterDriver}
          onChange={setFilterDriver}
          placeholder="Tìm tài xế..."
          className="management-driver-filter"
        />

        {/* Text Search */}
        <div className="management-filter-search relative">
          <Search className="w-4.5 h-4.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Tìm sản lượng"
            placeholder="Container, hãng tàu, ghi chú…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="management-input w-full pl-10 pr-9"
          />
          {searchQuery && (
            <button 
              type="button"
              aria-label="Xóa từ khóa tìm kiếm"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
      )}

      {activeTab === 'settings_users' || activeTab === 'settings_master' ? (
        <AdminSettingsView
          tab={activeTab === 'settings_master' ? 'config' : 'users'}
          accounts={accounts}
          configLists={configLists}
          onCreateAccount={onCreateAccount}
          onToggleAccountActive={onToggleAccountActive}
          onDeleteAccount={onDeleteAccount}
          onUpdateAccountEmail={onUpdateAccountEmail}
          onSetDriverPin={onSetDriverPin}
          onAddShippingLine={onAddShippingLine}
          onToggleShippingLine={onToggleShippingLine}
          onAddContainerSize={onAddContainerSize}
          onToggleContainerSize={onToggleContainerSize}
          onToggleOperationType={onToggleOperationType}
          onAddOperationType={onAddOperationType}
          onAddDaoChuyenSubtype={onAddDaoChuyenSubtype}
          onToggleDaoChuyenSubtype={onToggleDaoChuyenSubtype}
          onAddDaoChuyenNote={onAddDaoChuyenNote}
          onToggleDaoChuyenNote={onToggleDaoChuyenNote}
          onAddEquipmentType={onAddEquipmentType}
          onToggleEquipmentType={onToggleEquipmentType}
          onAddContainerType={onAddContainerType}
          onToggleContainerType={onToggleContainerType}
          onAddNotePreset={onAddNotePreset}
          onToggleNotePreset={onToggleNotePreset}
          onDeleteNotePreset={onDeleteNotePreset}
        />
      ) : activeTab === 'overview' ? (
        <DashboardOverview drivers={drivers} sizes={sizes} operations={operations} />
      ) : scopedLoading && scopedJobs.length === 0 ? (
        <ReportLoadingPlaceholder />
      ) : activeTab === 'report' ? (
        <AccountingReportPanel jobs={filteredJobs} rates={rates} subtitle={getShiftSubtitle()} />
      ) : activeTab === 'driver' ? (
        <DriverProductionReport
          jobs={filteredJobs}
          drivers={reportDrivers}
          operations={operations}
          title="Bảng Tổng Hợp Sản Lượng Theo Tài Xế"
          subtitle={getShiftSubtitle()}
          periodFrom={periodFrom}
          periodTo={periodTo}
        />
      ) : activeTab === 'nang_ha' ? (
        <OperationSummaryReport
          jobs={filteredJobs}
          lines={reportLines}
          sizes={sizes}
          blocks={nangHaBlocks}
          rowGroups={nangHaRowGroups}
          title="Bảng Tổng Hợp Sản Lượng Nâng, Hạ"
          subtitle={getShiftSubtitle()}
          reportType="nang_ha"
          periodFrom={periodFrom}
          periodTo={periodTo}
          reconciliations={reconciliations}
          onSaveReconciliation={handleSaveReconciliation}
        />
      ) : activeTab === 'dao_chuyen' ? (
        <OperationSummaryReport
          jobs={filteredJobs}
          lines={reportLines}
          sizes={sizes}
          blocks={daoChuyenBlocks}
          rowGroups={daoChuyenRowGroups}
          title="Bảng Tổng Hợp Sản Lượng Đảo Chuyển"
          subtitle={getShiftSubtitle()}
          reportType="dao_chuyen"
          periodFrom={periodFrom}
          periodTo={periodTo}
          reconciliations={reconciliations}
          onSaveReconciliation={handleSaveReconciliation}
        />
      ) : (
      <>
      {/* 3. The Report View (Matching the requested template) */}
      <div className="management-production">
        <div className="management-panel management-production-panel print:border-none print:shadow-none print:p-0 print:w-full">
          
          {/* Paper Title Header */}
          <div className="management-production-heading text-center mb-6 space-y-1">
            <h2 className="text-xl md:text-2xl font-black text-black tracking-wide border-b-2 border-black inline-block pb-1 uppercase">
              Báo Cáo Theo Ca Cuối Ngày
            </h2>
            <p className="text-sm font-bold text-slate-800">
              {getShiftSubtitle()}
            </p>
            <p className="text-xs text-slate-600 font-semibold">
              Người thực hiện: <span className="underline font-bold text-slate-900">{getSelectedDriverName()}</span>
            </p>
          </div>

          {/* Grid Container Table */}
          <div className="management-production-table management-production-entries overflow-x-auto border border-black max-w-full">
            <table className="w-full text-center text-xs border-collapse table-fixed select-text">
              <colgroup>
                <col className="w-[40px]" />
                <col className="w-[130px]" />
                <col className="w-[120px]" />
                <col className="w-[100px]" />
                <col className="w-[40px]" />
                <col className="w-[40px]" />
                {Array.from({ length: sizes.length * operations.length }).map((_, i) => (
                  <col key={i} className="w-[44px]" />
                ))}
                <col className="w-[180px]" />
                <col className="w-[80px] print-collapse-col" />
              </colgroup>
              <thead>
                {/* 1st Header Row */}
                <tr className="bg-[#FFD966] text-black font-extrabold border-b border-black">
                  <th rowSpan={2} className="border-r border-black p-1 w-[40px] text-[11px]">TT</th>
                  <th rowSpan={2} className="border-r border-black p-1 w-[130px] text-[11px]">Ngày</th>
                  <th rowSpan={2} className="border-r border-black p-1 w-[120px] text-[11px]">Số hiệu container</th>
                  <th rowSpan={2} className="border-r border-black p-1 w-[100px] text-[11px]">Lines</th>
                  <th rowSpan={2} className="border-r border-black p-1 w-[40px] text-[11px]">Hãng</th>
                  <th rowSpan={2} className="border-r border-black p-1 w-[40px] text-[11px]">Size</th>

                  {/* Operations Groups - lấy từ Thiết Lập Hệ Thống */}
                  {operations.map((op) => (
                    <th key={op.code} colSpan={sizes.length} className="border-r border-black p-1 text-[11px] bg-[#FFE599]">
                      {op.label}
                    </th>
                  ))}

                  <th rowSpan={2} className="p-1 w-[180px] text-[11px]">Ghi chú</th>
                  <th rowSpan={2} className="p-1 w-[80px] text-[11px] border-l border-black no-print">Thao tác</th>
                </tr>

                {/* 2nd Header Row (Sub-columns) */}
                <tr className="bg-[#FFF2CC] text-black font-bold border-b border-black">
                  {operations.map((op) => (
                    <React.Fragment key={op.code}>
                      {sizes.map((size) => (
                        <th
                          key={`${op.code}-${size.code}`}
                          className="border-r border-black text-[9px] font-extrabold py-1 px-0 bg-[#FFF2CC] overflow-hidden whitespace-nowrap"
                        >
                          {size.label}
                        </th>
                      ))}
                    </React.Fragment>
                  ))}
                </tr>
              </thead>

              <tbody className="divide-y divide-black text-black bg-white font-medium font-mono">
                {dashboardRows.length === 0 ? (
                  <tr>
                    <td colSpan={6 + sizes.length * operations.length + 2} className="py-12 text-center text-slate-400 font-sans italic">
                      {pagedLoading ? 'Đang tải...' : 'Không tìm thấy dữ liệu chấm công cho bộ lọc hiện tại.'}
                    </td>
                  </tr>
                ) : (
                  dashboardRows.map((job, localIdx) => {
                    const idx = dashboardPage * DASHBOARD_PAGE_SIZE + localIdx;
                    return (
                      <tr key={job.id} className="hover:bg-slate-50 border-b border-black h-8">
                        {/* Static Columns */}
                        <td className="border-r border-black font-sans font-bold">{idx + 1}</td>
                        <td className="border-r border-black text-[10px] text-slate-800 tracking-tighter">
                          {formatDateTime(job.timestamp).split(' ')[0]} <span className="text-[9px] text-slate-500">{formatDateTime(job.timestamp).split(' ')[1]}</span>
                        </td>
                        <td className="border-r border-black font-bold tracking-wider text-[11px]">{job.containerNo}</td>
                        <td className="border-r border-black text-[10px] text-slate-700">{job.line}</td>
                        <td className="border-r border-black"></td> {/* Empty 'Hãng' column matching image */}
                        <td className="border-r border-black font-bold text-[11px]">{job.size.replace('RF', '')}</td>

                        {/* Dynamic Sub-columns checkmarks */}
                        {operations.map((op) => {
                          return sizes.map((size) => {
                            const isMatched = job.operation === op.code && job.size === size.code;
                            return (
                              <td
                                key={`${op.code}-${size.code}`}
                                className={`border-r border-black text-[11px] font-black font-sans ${isMatched ? 'bg-amber-100/50' : ''}`}
                              >
                                {isMatched ? 'X' : ''}
                              </td>
                            );
                          });
                        })}

                        {/* Notes Column - canh trái trên web (dễ đọc ghi chú dài), canh giữa khi in cho đẹp và đồng bộ với các cột khác */}
                        <td
                          className="text-left print:text-center px-2 font-sans text-[11px] text-slate-800 whitespace-nowrap truncate max-w-[180px]"
                          title={formatJobNotesDisplay(job)}
                        >
                          {formatJobNotesDisplay(job)}
                        </td>

                        {/* Interactive Edit/Delete Actions (Hidden in Print) */}
                        <td className="border-l border-black p-1 text-center space-x-1 no-print font-sans">
                          <button
                            onClick={() => handleOpenEditModal(job)}
                            disabled={isMutating}
                            className="p-1 hover:bg-amber-100 text-amber-700 rounded transition-colors inline-block cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            title="Sửa thông tin"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={async () => {
                              if (isMutating) return;
                              if (confirm(`Bạn có chắc muốn xoá công ${job.containerNo}?`)) {
                                setDeletingJobId(job.id);
                                try {
                                  await onDeleteJob(job.id);
                                } finally {
                                  setDeletingJobId(null);
                                }
                              }
                            }}
                            disabled={isMutating}
                            className="p-1 hover:bg-red-50 text-red-600 rounded transition-colors inline-block cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            title="Xoá dòng"
                          >
                            {deletingJobId === job.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}

                {/* TỔNG CỘNG ROW (Exact match of totals at bottom) */}
                <tr className="management-report-total bg-[#F2F2F2] font-extrabold border-t-2 border-b-2 border-black h-8 text-[11px] font-sans">
                  <td colSpan={6} className="border-r border-black text-right pr-4 font-black">
                    Tổng cộng
                  </td>

                  {/* Sum counters for tất cả cột con operation x size */}
                  {operations.map((op) => {
                    return sizes.map((size) => {
                      const colSum = getSubColumnTotal(op.code, size.code);
                      return (
                        <td key={`total-${op.code}-${size.code}`} className="border-r border-black font-black text-black">
                          {colSum > 0 ? colSum : ''}
                        </td>
                      );
                    });
                  })}

                  <td className="border-black"></td> {/* Notes placeholder */}
                  <td className="border-l border-black no-print"></td> {/* Actions placeholder */}
                </tr>
              </tbody>
            </table>
          </div>

          {/* Phân trang - 20 dòng/trang, đổi trang là gọi API tải trang mới (trừ khi đang tìm kiếm) */}
          <div className="flex flex-wrap items-center justify-between gap-2 mt-4 no-print">
            <span className="text-xs font-semibold text-slate-500">
              {dashboardTotal === 0
                ? 'Không có dữ liệu'
                : `Trang ${dashboardPage + 1}/${dashboardTotalPages} - tổng ${dashboardTotal} dòng`}
              {pagedLoading && <Loader2 className="inline w-3.5 h-3.5 ml-1.5 animate-spin align-text-bottom" />}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                aria-label="Trang trước"
                onClick={() => setDashboardPage((p) => Math.max(0, p - 1))}
                disabled={dashboardPage === 0 || pagedLoading}
                className="p-1.5 border border-slate-300 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                aria-label="Trang sau"
                onClick={() => setDashboardPage((p) => Math.min(dashboardTotalPages - 1, p + 1))}
                disabled={dashboardPage >= dashboardTotalPages - 1 || pagedLoading}
                className="p-1.5 border border-slate-300 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Bottom Signatures Block */}
          <div className="hidden print:grid grid-cols-2 mt-12 text-center text-xs font-bold font-sans">
            <div className="space-y-16">
              <div>
                <p className="uppercase tracking-wider">Lái xe</p>
                <p className="text-[10px] text-slate-500 font-normal italic">(Ký và ghi rõ họ tên)</p>
              </div>
              <p className="text-sm font-extrabold underline text-slate-950">
                {filterDriver !== 'all' ? getSelectedDriverName() : '...................................................'}
              </p>
            </div>

            <div className="space-y-16">
              <div>
                <p className="uppercase tracking-wider">ICD TÂN CẢNG HẢI PHÒNG</p>
                <p className="text-[10px] text-slate-500 font-normal italic">(Ký và ghi rõ họ tên)</p>
              </div>
              <p className="text-sm font-extrabold italic text-slate-400">
                Chưa ký đóng dấu
              </p>
            </div>
          </div>

        </div>
      </div>
      </>
      )}

      {/* 4. Accountant/Admin Add & Edit Dialog (Modal) */}
      {showModal && (
        <div className="management-modal-backdrop no-print">
          <div className="management-modal" role="dialog" aria-modal="true" aria-labelledby="management-job-dialog-title">
            <button 
              onClick={() => setShowModal(false)}
              aria-label="Đóng biểu mẫu" className="management-icon-button management-modal-close"
            >
              <X className="w-5 h-5" />
            </button>

            <h2 id="management-job-dialog-title" className="management-modal-title">
              {isEditing ? 'Sửa lượt chấm công' : 'Thêm lượt chấm công'}
            </h2>

            {formErrorWarning && (
              <div className="mb-4 bg-amber-50 border-2 border-amber-400 p-3 rounded-xl text-amber-900 text-xs flex items-start space-x-2.5">
                <AlertTriangle className="w-4.5 h-4.5 text-amber-600 shrink-0 mt-0.5" />
                <p className="text-amber-800">{formErrorWarning}</p>
              </div>
            )}

            <form onSubmit={handleSaveJob} className="space-y-4">
              {/* Container number - không ép định dạng khi đang gõ để tránh vỡ IME tiếng Việt */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700 uppercase">Số hiệu Container *</label>
                <input
                  type="text"
                  value={formContainerNo}
                  onChange={(e) => setFormContainerNo(e.target.value)}
                  onBlur={() => setFormContainerNo((v) => cleanContainerNo(v))}
                  onPaste={(e) => { e.preventDefault(); setFormContainerNo(cleanPastedContainerNo(e)); }}
                  placeholder="Ví dụ: TRHU4320650"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono font-bold uppercase focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                  required
                />
                <p className="text-[11px] text-slate-500">Đúng chuẩn: 4 chữ cái + 7 chữ số, ví dụ <span className="font-mono font-bold">TRHU4320650</span></p>
              </div>

              {/* Driver */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700 uppercase">Lái xe thực hiện *</label>
                <select
                  value={formDriverId}
                  onChange={(e) => setFormDriverId(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-bold focus:outline-none"
                >
                  {drivers.map(d => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>

              {/* Line and Size */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 uppercase">Hãng Tàu *</label>
                  <select
                    value={formLine}
                    onChange={(e) => setFormLine(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-bold focus:outline-none"
                  >
                    {shippingLines.map(line => (
                      <option key={line} value={line}>{line}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 uppercase">Kích Thước *</label>
                  <select
                    value={formSize}
                    onChange={(e) => setFormSize(e.target.value as ContainerSize)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-bold focus:outline-none"
                  >
                    {sizes.map((s) => (
                      <option key={s.code} value={s.code}>{s.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Operation type */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700 uppercase">Loại tác nghiệp *</label>
                <select
                  value={formOperation}
                  onChange={(e) => setFormOperation(e.target.value as OperationType)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-bold focus:outline-none"
                >
                  {operations.map((op) => (
                    <option key={op.code} value={op.code}>{op.label}</option>
                  ))}
                </select>
              </div>

              {(configLists.equipmentTypes.length > 0 || configLists.containerTypes.length > 0) && (
                <div className="grid grid-cols-2 gap-3">
                  {configLists.containerTypes.length > 0 && (
                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-slate-700 uppercase">Loại container *</label>
                      <select
                        value={formContainerType}
                        onChange={(e) => setFormContainerType(e.target.value)}
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-bold focus:outline-none"
                      >
                        {configLists.containerTypes.map((ct) => (
                          <option key={ct.code} value={ct.code}>{ct.label}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {configLists.equipmentTypes.length > 0 && (
                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-slate-700 uppercase">Thiết bị sử dụng *</label>
                      <select
                        value={formEquipment}
                        onChange={(e) => setFormEquipment(e.target.value)}
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-bold focus:outline-none"
                      >
                        {configLists.equipmentTypes.map((eq) => (
                          <option key={eq.code} value={eq.code}>{eq.label}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {formOperation === 'dao_chuyen' && configLists.daoChuyenNotes.length > 0 && (
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 uppercase">Ghi chú đảo chuyển *</label>
                  <select
                    value={formDaoChuyenNoteCode}
                    onChange={(e) => setFormDaoChuyenNoteCode(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-bold focus:outline-none"
                  >
                    {configLists.daoChuyenNotes.map((note) => (
                      <option key={note.code} value={note.code}>{note.label}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Container status & thời gian thực hiện - ca làm việc tự suy ra từ thời gian này
                  (hiển thị dạng nhãn), không cho chọn tay riêng để tránh lệch với dữ liệu thật. */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 uppercase">Container *</label>
                  <select
                    value={formCargoStatus}
                    onChange={(e) => setFormCargoStatus(e.target.value as 'rong' | 'hang')}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-bold focus:outline-none"
                  >
                    <option value="hang">Có hàng</option>
                    <option value="rong">Rỗng</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-slate-700 uppercase">Thời gian *</label>
                    {formTime && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          getAutoShift(new Date(formTime)) === 'day' ? 'bg-amber-100 text-amber-700' : 'bg-indigo-100 text-indigo-700'
                        }`}
                      >
                        {getAutoShift(new Date(formTime)) === 'day' ? 'Ca ngày' : 'Ca đêm'}
                      </span>
                    )}
                  </div>
                  <DatePicker
                    showTime={{ format: 'HH:mm' }}
                    format="DD/MM/YYYY HH:mm"
                    value={formTime ? dayjs(formTime) : null}
                    onChange={(date) => setFormTime(date ? date.format('YYYY-MM-DDTHH:mm') : '')}
                    allowClear={false}
                    className="w-full !h-[38px] !rounded-lg !border !border-slate-300"
                  />
                </div>
              </div>

              {/* Notes - ẩn khi Đảo chuyển vì đã có Ghi chú đảo chuyển ở trên đóng vai trò ghi chú của lượt này */}
              {formOperation !== 'dao_chuyen' && (
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 uppercase">Ghi chú</label>
                  <input
                    type="text"
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    placeholder="Ghi chú chi tiết (ví dụ: Đảo chuyển hầm tàu...)"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none"
                  />
                </div>
              )}

              <div className="pt-3 flex justify-end space-x-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  disabled={isSavingJob}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 text-sm font-bold hover:bg-slate-50 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Huỷ bỏ
                </button>
                <button
                  type="submit"
                  disabled={isSavingJob}
                  className="management-button management-button-primary"
                >
                  {isSavingJob && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isSavingJob ? (isEditing ? 'Đang cập nhật...' : 'Đang thêm...') : (isEditing ? 'Cập nhật' : 'Thêm mới')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </ManagementLayout>
  );
}

function ReportLoadingPlaceholder() {
  return (
    <div className="flex-1 flex items-center justify-center p-12 text-slate-400">
      <Loader2 className="w-5 h-5 animate-spin mr-2" />
      <span className="text-sm font-bold">Đang tải dữ liệu...</span>
    </div>
  );
}
