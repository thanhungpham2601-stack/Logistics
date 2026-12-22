import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { Driver, JobEntry, UserRole } from './types';
import LoginScreen from './components/LoginScreen';
import DriverView from './components/DriverView';
import AccountantView from './components/AccountantView';
import { Loader2 } from 'lucide-react';
import { supabase } from './lib/supabase';
import {
  Account,
  ConfigLists,
  createAccount,
  createJob,
  createNotePreset,
  deleteAccount,
  deleteJob,
  deleteNotePreset,
  fetchAccountByAuthUserId,
  fetchAccountByEmail,
  fetchAccounts,
  fetchConfigLists,
  fetchJobs,
  fetchOperationRates,
  linkAuthUserId,
  setContainerSizeActive,
  setDriverPin,
  setContainerTypeActive,
  setDaoChuyenNoteActive,
  setDaoChuyenSubtypeActive,
  setEquipmentTypeActive,
  setNotePresetActive,
  setOperationTypeActive,
  setShippingLineActive,
  updateAccount,
  updateJob,
  upsertContainerSize,
  upsertContainerType,
  upsertDaoChuyenNote,
  upsertDaoChuyenSubtype,
  upsertEquipmentType,
  upsertOperationType,
  upsertShippingLine,
} from './lib/api';
import { OperationRateRow } from './lib/supabaseTypes';
import { addDaysToDateStr, getDateRangeUtc, todayVN } from './utils';

const CURRENT_ACCOUNT_KEY = 'icd_current_account_id';
// Cờ bền (sống qua cả việc đóng/mở lại trình duyệt) đánh dấu "người dùng vừa chủ động đăng
// xuất" - chỉ bị xoá khi họ tự bấm "Đăng nhập bằng Google" lần nữa. Dùng localStorage (không
// phải biến trong bộ nhớ) vì cần chặn cả trường hợp mở lại web sau khi đã đóng hẳn trình duyệt,
// không chỉ trong lúc đang mở tab.
const EXPLICIT_LOGOUT_KEY = 'icd_explicit_logout';

function homePathFor(account: Account): string {
  return account.role === 'driver' ? '/driver' : '/accountant';
}

// Màn tài xế chỉ hiển thị ca đang chạy và chỉ cho sửa/xoá lượt trong 3 ngày gần nhất, nên chỉ cần
// tải đúng cửa sổ đó. Tải "toàn bộ lịch sử của 1 tài xế" (không kèm khoảng ngày) là bẫy: PostgREST
// chặn ở db-max-rows (mặc định 1000) và fetchJobs sắp xếp performed_at TĂNG DẦN, nên khi tài xế
// tích luỹ đủ 1000 lượt thì phần bị cắt lại chính là những lượt MỚI NHẤT - danh sách trống trơn
// dù dữ liệu vẫn nằm trong DB và admin vẫn thấy.
const DRIVER_JOBS_WINDOW_DAYS = 3;
const driverJobsRange = () => getDateRangeUtc(addDaysToDateStr(todayVN(), -DRIVER_JOBS_WINDOW_DAYS), todayVN());

export default function App() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [jobs, setJobs] = useState<JobEntry[]>([]);
  const [configLists, setConfigLists] = useState<ConfigLists>({ sizes: [], operations: [], lines: [], daoChuyenSubtypes: [], daoChuyenNotes: [], notePresets: [], equipmentTypes: [], containerTypes: [] });
  const [rates, setRates] = useState<OperationRateRow[]>([]);

  const [currentAccount, setCurrentAccount] = useState<Account | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [resolvingAuth, setResolvingAuth] = useState(false);
  // Supabase có thể bắn lại sự kiện SIGNED_IN (không phải đăng nhập mới) khi tab lấy lại focus
  // hoặc khi tự làm mới token. Cờ này chặn việc tự đăng nhập lại ngay sau khi người dùng chủ
  // động bấm Đăng xuất, tránh vòng lặp "đăng xuất xong lại tự vào lại".
  const isLoggingOutRef = useRef(false);
  const navigate = useNavigate();

  const loadAll = async () => {
    const [accountsData, configData, ratesData] = await Promise.all([
      fetchAccounts(),
      fetchConfigLists(),
      fetchOperationRates(),
    ]);
    setAccounts(accountsData);
    setDrivers(accountsData.filter((a) => a.role === 'driver' && a.isActive).map((a) => ({ id: a.id, name: a.fullName, phone: a.phone, licenseNumber: a.licenseNumber })));
    setConfigLists(configData);
    setRates(ratesData);
    // Kế toán/Admin: KHÔNG tin localStorage cho phiên đăng nhập - phiên chỉ hợp lệ khi Supabase
    // Auth xác nhận có session Google thật (xử lý ở effect riêng bên dưới).
    // Tài xế: đăng nhập bằng mã PIN, không có session Supabase Auth thật để tự xác nhận lại - nên
    // CÓ khôi phục từ localStorage (chỉ áp dụng cho role driver) để không bắt nhập lại PIN mỗi khi
    // tải lại trang, miễn là chưa bấm "Đăng xuất" (EXPLICIT_LOGOUT_KEY).
    let restoredDriver: Account | null = null;
    if (localStorage.getItem(EXPLICIT_LOGOUT_KEY) !== '1') {
      const savedId = localStorage.getItem(CURRENT_ACCOUNT_KEY);
      if (savedId) {
        const restored = accountsData.find((a) => a.id === savedId && a.role === 'driver' && a.isActive);
        if (restored) {
          setCurrentAccount(restored);
          restoredDriver = restored;
        }
      }
    }
    // Tài xế: tải đúng cửa sổ 3 ngày gần nhất của RIÊNG MÌNH (xem ca đang chạy + sửa lượt cũ),
    // xem DRIVER_JOBS_WINDOW_DAYS. Kế toán/Admin thì mặc định chỉ tải đúng HÔM NAY - tải cả lịch sử
    // job_entries của toàn hệ thống mỗi lần vào trang rất tốn băng thông khi dữ liệu tích luỹ
    // nhiều tháng; mỗi báo cáo tổng hợp bên AccountantView tự tải đúng khoảng ngày/ca đang xem.
    const jobsData = restoredDriver
      ? await fetchJobs({ driverId: restoredDriver.id, ...driverJobsRange() })
      : await fetchJobs(getDateRangeUtc(todayVN(), todayVN()));
    setJobs(jobsData);
  };

  useEffect(() => {
    loadAll()
      .catch((err) => setLoadError(err.message ?? String(err)))
      .finally(() => setLoading(false));
  }, []);

  // Trình duyệt (đặc biệt Safari trên iPad) có thể phục hồi trang từ bfcache khi bấm Back/Forward
  // hoặc mở lại tab - lúc đó DOM cũ được vẽ lại nguyên trạng mà KHÔNG chạy lại các effect xác thực
  // ở trên, nên có thể vẫn thấy trang đã đăng nhập dù đã đăng xuất. Buộc tải lại thật để luôn chạy
  // lại toàn bộ logic xác thực từ đầu.
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  // ===================== Xác thực qua Google (Supabase Auth) =====================
  useEffect(() => {
    // getSession() (chạy khi mount) và sự kiện SIGNED_IN của onAuthStateChange thường bắn gần như
    // cùng lúc cho CÙNG 1 session vừa đăng nhập - chặn resolve trùng để tránh lần gọi sau ghi đè
    // mất thông báo lỗi của lần gọi trước.
    let resolvedForUserId: string | null = null;

    const resolveGoogleAccount = async (authUserId: string, email: string | undefined) => {
      // Đang chủ động đăng xuất, hoặc đã đăng xuất từ trước (kể cả sau khi đóng/mở lại trình
      // duyệt) - không tự đăng nhập lại cho tới khi người dùng tự bấm nút Google lần nữa.
      if (isLoggingOutRef.current || localStorage.getItem(EXPLICIT_LOGOUT_KEY) === '1') return;
      if (resolvedForUserId === authUserId) return;
      resolvedForUserId = authUserId;

      setResolvingAuth(true);
      setAuthError(null);
      try {
        let account = await fetchAccountByAuthUserId(authUserId);
        if (!account && email) {
          account = await fetchAccountByEmail(email);
          if (account) await linkAuthUserId(account.id, authUserId);
        }
        if (!account || !account.isActive) {
          setAuthError('Email này chưa được cấp quyền truy cập hệ thống. Vui lòng liên hệ quản trị viên.');
          await supabase.auth.signOut();
          setCurrentAccount(null);
          localStorage.removeItem(CURRENT_ACCOUNT_KEY);
          return;
        }
        setCurrentAccount(account);
        localStorage.setItem(CURRENT_ACCOUNT_KEY, account.id);
        // Chỉ tự điều hướng khi đang đứng ở 1 trong 2 trang đăng nhập - tránh việc Supabase bắn lại
        // SIGNED_IN lúc tab lấy focus/refresh token làm bật người dùng ra khỏi trang họ đang xem
        // (VD: đang xem "Báo Cáo Theo Tài Xế" thì bị đá về Danh Sách Sản Lượng).
        if (window.location.pathname === '/login' || window.location.pathname === '/manage/login') {
          navigate(homePathFor(account), { replace: true });
        }
      } catch (err) {
        // Không để lỗi (mạng, Supabase...) rơi mất im lặng - phải luôn có thông báo cho người dùng.
        console.error('Lỗi xác thực Google:', err);
        setAuthError('Có lỗi khi xác thực tài khoản, vui lòng thử lại.');
        resolvedForUserId = null; // cho phép thử lại nếu bấm đăng nhập lại
      } finally {
        setResolvingAuth(false);
      }
    };

    // Kiểm tra session đã có sẵn (VD: tải lại trang sau khi đã đăng nhập Google trước đó)
    supabase.auth.getSession().then(({ data }) => {
      const user = data.session?.user;
      if (user) resolveGoogleAccount(user.id, user.email);
    });

    // Bắt sự kiện đăng nhập Google vừa hoàn tất (redirect quay lại từ Google) hoặc đăng xuất
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session?.user) {
        resolveGoogleAccount(session.user.id, session.user.email);
      } else if (event === 'SIGNED_OUT') {
        resolvedForUserId = null;
        setCurrentAccount(null);
        localStorage.removeItem(CURRENT_ACCOUNT_KEY);
      }
    });

    return () => subscription.subscription.unsubscribe();
  }, [navigate]);

  const refreshAccounts = async () => {
    const accountsData = await fetchAccounts();
    setAccounts(accountsData);
    setDrivers(accountsData.filter((a) => a.role === 'driver' && a.isActive).map((a) => ({ id: a.id, name: a.fullName, phone: a.phone, licenseNumber: a.licenseNumber })));
  };

  const refreshConfig = async () => {
    setConfigLists(await fetchConfigLists());
  };

  // Tài xế chọn tên + nhập đúng PIN (đã xác thực ở LoginScreen qua verifyDriverPin) - vào thẳng
  // /driver, không qua Google.
  const handleDriverPinLogin = (account: Account) => {
    setCurrentAccount(account);
    localStorage.setItem(CURRENT_ACCOUNT_KEY, account.id);
    // "jobs" ở App có thể đang chỉ chứa dữ liệu hôm nay (mặc định phía kế toán/admin) - tải lại
    // đúng cửa sổ 3 ngày CỦA RIÊNG tài xế này để màn hình chấm công/lịch sử của họ đủ dữ liệu.
    fetchJobs({ driverId: account.id, ...driverJobsRange() }).then(setJobs);
    navigate('/driver', { replace: true });
  };

  const handleSetDriverPin = async (accountId: string, pin: string) => {
    await setDriverPin(accountId, pin);
  };

  const handleLogout = async () => {
    isLoggingOutRef.current = true;
    setCurrentAccount(null);
    localStorage.removeItem(CURRENT_ACCOUNT_KEY);
    localStorage.setItem(EXPLICIT_LOGOUT_KEY, '1');
    await supabase.auth.signOut();
    // Dọn sạch tay mọi session Supabase còn sót lại trong localStorage (phòng khi signOut()
    // không xoá kịp do lỗi mạng/race) - đảm bảo tải lại trang sau khi đăng xuất (VD: gõ lại
    // URL, xoá bớt "/login") chắc chắn không tự đăng nhập lại vì đọc thấy session cũ.
    Object.keys(localStorage)
      .filter((key) => key.startsWith('sb-'))
      .forEach((key) => localStorage.removeItem(key));
    navigate('/login', { replace: true });
  };

  // ===================== Driver job entry =====================
  // Thêm/sửa/xoá 1 lượt xong thì vá thẳng vào state "jobs" đang có sẵn trong bộ nhớ (thêm/thay/bỏ
  // đúng 1 dòng) thay vì gọi lại refreshJobs() (tải TOÀN BỘ lịch sử job_entries). Với ~130 lượt/
  // ngày, gọi full-fetch sau MỖI lượt sẽ tốn băng thông free-tier Supabase rất nhanh khi lịch sử
  // tích luỹ nhiều tháng - vá state cục bộ vẫn đủ chính xác cho phiên làm việc hiện tại, chỉ có
  // rủi ro lệch nhẹ nếu THIẾT BỊ KHÁC vừa thêm dữ liệu (đã có refresh riêng khi vào tab Danh Sách
  // Sản Lượng bên AccountantView để bù lại).
  const handleAddJob = async (payload: Omit<JobEntry, 'id' | 'driverId' | 'driverName'>) => {
    if (!currentAccount) return;
    const created = await createJob({
      driverId: currentAccount.id,
      createdBy: currentAccount.id,
      performedAt: payload.timestamp,
      shift: payload.shift,
      containerNo: payload.containerNo,
      line: payload.line,
      size: payload.size,
      operation: payload.operation,
      cargoStatus: payload.cargoStatus,
      subType: payload.subType,
      equipment: payload.equipment,
      containerType: payload.containerType,
      notes: payload.notes,
    });
    setJobs((prev) => [...prev, created]);
  };

  // Accountant/Admin adding a job on behalf of any driver
  const handleAddJobAdmin = async (job: JobEntry) => {
    if (!currentAccount) return;
    const created = await createJob({
      driverId: job.driverId,
      createdBy: currentAccount.id,
      performedAt: job.timestamp,
      shift: job.shift,
      containerNo: job.containerNo,
      line: job.line,
      size: job.size,
      operation: job.operation,
      cargoStatus: job.cargoStatus,
      subType: job.subType,
      equipment: job.equipment,
      containerType: job.containerType,
      notes: job.notes,
    });
    setJobs((prev) => [...prev, created]);
  };

  const handleUpdateJob = async (job: JobEntry) => {
    const updated = await updateJob(job.id, {
      driverId: job.driverId,
      performedAt: job.timestamp,
      shift: job.shift,
      containerNo: job.containerNo,
      line: job.line,
      size: job.size,
      operation: job.operation,
      cargoStatus: job.cargoStatus,
      subType: job.subType ?? null,
      equipment: job.equipment ?? null,
      containerType: job.containerType ?? null,
      notes: job.notes,
    });
    setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
  };

  const handleDeleteJob = async (jobId: string) => {
    await deleteJob(jobId);
    setJobs((prev) => prev.filter((j) => j.id !== jobId));
  };

  const refreshDriverJobs = useCallback(async (driverId: string) => {
    setJobs(await fetchJobs({ driverId, ...driverJobsRange() }));
  }, []);

  // ===================== Admin: accounts =====================
  const handleCreateAccount = async (input: { username: string; fullName: string; role: UserRole; phone?: string; licenseNumber?: string; email?: string }) => {
    const account = await createAccount(input);
    await refreshAccounts();
    return account;
  };

  const handleToggleAccountActive = async (id: string, isActive: boolean) => {
    await updateAccount(id, { isActive });
    await refreshAccounts();
  };

  const handleUpdateAccountEmail = async (id: string, email: string) => {
    await updateAccount(id, { email });
    await refreshAccounts();
  };

  const handleDeleteAccount = async (id: string) => {
    await deleteAccount(id);
    await refreshAccounts();
  };

  // ===================== Admin: config lists =====================
  const handleAddShippingLine = async (code: string, name: string) => {
    await upsertShippingLine({ code, name });
    await refreshConfig();
  };

  const handleToggleShippingLine = async (code: string, isActive: boolean) => {
    await setShippingLineActive(code, isActive);
    await refreshConfig();
  };

  const handleAddContainerSize = async (code: string, label: string) => {
    await upsertContainerSize({ code, label });
    await refreshConfig();
  };

  const handleToggleContainerSize = async (code: string, isActive: boolean) => {
    await setContainerSizeActive(code, isActive);
    await refreshConfig();
  };

  const handleToggleOperationType = async (code: string, isActive: boolean) => {
    await setOperationTypeActive(code, isActive);
    await refreshConfig();
  };

  const handleAddOperationType = async (code: string, label: string) => {
    await upsertOperationType({ code, label });
    await refreshConfig();
  };

  const handleAddDaoChuyenSubtype = async (code: string, label: string) => {
    await upsertDaoChuyenSubtype({ code, label });
    await refreshConfig();
  };

  const handleToggleDaoChuyenSubtype = async (code: string, isActive: boolean) => {
    await setDaoChuyenSubtypeActive(code, isActive);
    await refreshConfig();
  };

  const handleAddDaoChuyenNote = async (code: string, label: string, subtypeCode: string) => {
    await upsertDaoChuyenNote({ code, label, subtype_code: subtypeCode });
    await refreshConfig();
  };

  const handleToggleDaoChuyenNote = async (code: string, isActive: boolean) => {
    await setDaoChuyenNoteActive(code, isActive);
    await refreshConfig();
  };

  const handleAddEquipmentType = async (code: string, label: string) => {
    await upsertEquipmentType({ code, label });
    await refreshConfig();
  };

  const handleToggleEquipmentType = async (code: string, isActive: boolean) => {
    await setEquipmentTypeActive(code, isActive);
    await refreshConfig();
  };

  const handleAddContainerType = async (code: string, label: string) => {
    await upsertContainerType({ code, label });
    await refreshConfig();
  };

  const handleToggleContainerType = async (code: string, isActive: boolean) => {
    await setContainerTypeActive(code, isActive);
    await refreshConfig();
  };

  const handleAddNotePreset = async (label: string) => {
    await createNotePreset(label);
    await refreshConfig();
  };

  const handleToggleNotePreset = async (id: string, isActive: boolean) => {
    await setNotePresetActive(id, isActive);
    await refreshConfig();
  };

  const handleDeleteNotePreset = async (id: string) => {
    await deleteNotePreset(id);
    await refreshConfig();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#eef2f6] flex flex-col items-center justify-center space-y-3 text-slate-500">
        <Loader2 className="w-8 h-8 animate-spin" style={{ color: 'var(--theme-primary)' }} />
        <p className="text-sm font-bold">Đang tải dữ liệu...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-[#eef2f6] flex flex-col items-center justify-center p-4">
        <div className="bg-white border border-red-200 rounded-2xl p-6 max-w-md text-center space-y-2 shadow-sm">
          <p className="text-red-700 font-bold">Không kết nối được Supabase</p>
          <p className="text-xs text-red-500">{loadError}</p>
        </div>
      </div>
    );
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={
          currentAccount ? (
            <Navigate to={homePathFor(currentAccount)} replace />
          ) : (
            <LoginScreen mode="driver" accounts={accounts} onDriverLogin={handleDriverPinLogin} />
          )
        }
      />

      <Route
        path="/manage/login"
        element={
          currentAccount ? (
            <Navigate to={homePathFor(currentAccount)} replace />
          ) : (
            <LoginScreen
              mode="staff"
              resolving={resolvingAuth}
              authError={authError}
              onBeforeGoogleSignIn={() => {
                isLoggingOutRef.current = false;
                localStorage.removeItem(EXPLICIT_LOGOUT_KEY);
              }}
            />
          )
        }
      />

      <Route
        path="/driver/*"
        element={
          currentAccount && currentAccount.role === 'driver' ? (
            <DriverView
              currentDriver={{ id: currentAccount.id, name: currentAccount.fullName, phone: currentAccount.phone, licenseNumber: currentAccount.licenseNumber }}
              onLogout={handleLogout}
              jobs={jobs}
              shippingLines={configLists.lines.filter((l) => l.is_active).map((l) => l.code)}
              sizes={configLists.sizes.filter((s) => s.is_active)}
              operations={configLists.operations.filter((o) => o.is_active)}
              daoChuyenNotes={configLists.daoChuyenNotes.filter((n) => n.is_active)}
              notePresets={configLists.notePresets.filter((n) => n.is_active)}
              equipmentTypes={configLists.equipmentTypes.filter((e) => e.is_active)}
              containerTypes={configLists.containerTypes.filter((c) => c.is_active)}
              onAddJob={handleAddJob}
              onUpdateJob={handleUpdateJob}
              onDeleteJob={handleDeleteJob}
              onRefreshJobs={refreshDriverJobs}
            />
          ) : (
            <Navigate to={currentAccount ? homePathFor(currentAccount) : '/login'} replace />
          )
        }
      />

      <Route
        path="/accountant/*"
        element={
          currentAccount && currentAccount.role !== 'driver' ? (
            <AccountantView
              jobs={jobs}
              drivers={drivers}
              rates={rates}
              shippingLines={configLists.lines.filter((l) => l.is_active).map((l) => l.code)}
              sizes={configLists.sizes.filter((s) => s.is_active)}
              operations={configLists.operations.filter((o) => o.is_active)}
              fullName={currentAccount.fullName}
              isAdmin={currentAccount.role === 'admin'}
              onAddJob={handleAddJobAdmin}
              onUpdateJob={handleUpdateJob}
              onDeleteJob={handleDeleteJob}
              onLogout={handleLogout}
              accounts={accounts}
              configLists={configLists}
              onCreateAccount={handleCreateAccount}
              onToggleAccountActive={handleToggleAccountActive}
              onDeleteAccount={handleDeleteAccount}
              onUpdateAccountEmail={handleUpdateAccountEmail}
              onSetDriverPin={handleSetDriverPin}
              onAddShippingLine={handleAddShippingLine}
              onToggleShippingLine={handleToggleShippingLine}
              onAddContainerSize={handleAddContainerSize}
              onToggleContainerSize={handleToggleContainerSize}
              onToggleOperationType={handleToggleOperationType}
              onAddOperationType={handleAddOperationType}
              onAddDaoChuyenSubtype={handleAddDaoChuyenSubtype}
              onToggleDaoChuyenSubtype={handleToggleDaoChuyenSubtype}
              onAddDaoChuyenNote={handleAddDaoChuyenNote}
              onToggleDaoChuyenNote={handleToggleDaoChuyenNote}
              onAddEquipmentType={handleAddEquipmentType}
              onToggleEquipmentType={handleToggleEquipmentType}
              onAddContainerType={handleAddContainerType}
              onToggleContainerType={handleToggleContainerType}
              onAddNotePreset={handleAddNotePreset}
              onToggleNotePreset={handleToggleNotePreset}
              onDeleteNotePreset={handleDeleteNotePreset}
            />
          ) : (
            <Navigate to={currentAccount ? homePathFor(currentAccount) : '/login'} replace />
          )
        }
      />

      <Route path="*" element={<Navigate to={currentAccount ? homePathFor(currentAccount) : '/login'} replace />} />
    </Routes>
  );
}
