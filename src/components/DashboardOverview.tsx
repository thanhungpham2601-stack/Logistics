import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  PieChart, Pie, Cell,
} from 'recharts';
import { BarChart3, ChartNoAxesCombined, TrendingUp, TrendingDown, Minus, Users, Ship, Activity, Sun, Moon, Package, PackageOpen, Loader2 } from 'lucide-react';
import { JobEntry, Driver } from '../types';
import { ContainerSizeRow, OperationTypeRow } from '../lib/supabaseTypes';
import { todayVN, addDaysToDateStr, daysBetweenDateStr, toVNDateStr, formatDateOnly, getDateRangeUtc, getAutoShift } from '../utils';
import { fetchJobs } from '../lib/api';
import DateRangePicker from './DateRangePicker';
import { ManagementPageHeading } from './ManagementLayout';

interface DashboardOverviewProps {
  drivers: Driver[];
  sizes: ContainerSizeRow[];
  operations: OperationTypeRow[];
}

const PALETTE = ['#2563eb', '#0f9d8c', '#8063d8', '#d88924', '#419bcd', '#d66f91', '#65759b', '#c45043'];

const CARGO_HANG_COLOR = '#059669';
const CARGO_RONG_COLOR = '#64748b';
const SHIFT_DAY_COLOR = 'var(--theme-primary)';
const SHIFT_NIGHT_COLOR = '#8bc9ed';
const FORMAT_NUMBER = new Intl.NumberFormat('vi-VN');
const FORMAT_DECIMAL = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function KpiCard({
  label, value, suffix, icon: Icon, deltaPct, colorVar,
}: {
  label: string;
  value: string;
  suffix?: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  deltaPct?: number | null;
  colorVar: string;
}) {
  return (
    <div className="management-panel management-kpi-card">
      <div
        className="management-stat-icon"
        style={{ backgroundColor: `color-mix(in srgb, ${colorVar} 10%, white)`, color: colorVar }}
      >
        <Icon className="w-5 h-5" />
      </div>
      <span className="management-stat-label">{label}</span>
      <span className="management-stat-value">
        {value}
        {suffix && <span>{suffix}</span>}
      </span>
      {deltaPct !== undefined && deltaPct !== null && (
        <span className={`management-kpi-change ${deltaPct > 0 ? 'text-emerald-700' : deltaPct < 0 ? 'text-red-700' : 'text-slate-500'}`}>
          {deltaPct > 0 ? <TrendingUp size={13} /> : deltaPct < 0 ? <TrendingDown size={13} /> : <Minus size={13} />}
          {FORMAT_DECIMAL.format(Math.abs(deltaPct))}% so với kỳ trước
        </span>
      )}
    </div>
  );
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="management-panel management-chart-card">
      <header className="management-chart-heading">
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </header>
      {children}
    </section>
  );
}

export default function DashboardOverview({ drivers, sizes, operations }: DashboardOverviewProps) {
  const today = todayVN();
  // Mặc định chỉ xem đúng hôm nay - không tự tải cả tháng dữ liệu ngay khi vào trang. Muốn xem xu
  // hướng nhiều ngày hơn thì tự mở rộng khoảng ngày ở bộ chọn bên dưới, lúc đó mới tải thêm.
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);

  const daysInRange = daysBetweenDateStr(from, to);
  const prevTo = addDaysToDateStr(from, -1);
  const prevFrom = addDaysToDateStr(prevTo, -(daysInRange - 1));
  const previousPeriodLabel = prevFrom === prevTo
    ? formatDateOnly(`${prevTo}T12:00:00Z`)
    : `${formatDateOnly(`${prevFrom}T12:00:00Z`)} – ${formatDateOnly(`${prevTo}T12:00:00Z`)}`;

  // Tải trực tiếp từ Supabase đúng khoảng ngày đang chọn (và kỳ liền trước để so sánh) mỗi khi đổi
  // khoảng ngày - không giữ toàn bộ lịch sử job_entries trong bộ nhớ, và luôn thấy ngay lượt chấm
  // công mới nhất (kể cả từ tài xế/thiết bị khác) mỗi lần mở lại tab này.
  const [periodJobs, setPeriodJobs] = useState<JobEntry[]>([]);
  const [prevPeriodJobs, setPrevPeriodJobs] = useState<JobEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadFailed(false);
    Promise.all([fetchJobs(getDateRangeUtc(from, to)), fetchJobs(getDateRangeUtc(prevFrom, prevTo))])
      .then(([curr, prev]) => {
        if (cancelled) return;
        setPeriodJobs(curr);
        setPrevPeriodJobs(prev);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to, prevFrom, prevTo, attempt]);

  const pctChange = (curr: number, prev: number): number | null => {
    if (prev === 0) return curr > 0 ? 100 : null;
    return ((curr - prev) / prev) * 100;
  };

  const totalCount = periodJobs.length;
  const prevCount = prevPeriodJobs.length;
  const avgPerDay = daysInRange > 0 ? totalCount / daysInRange : 0;
  const activeDrivers = new Set(periodJobs.map((j) => j.driverId)).size;
  const activeLines = new Set(periodJobs.map((j) => j.line)).size;
  // Suy ca từ chính thời điểm thực hiện, KHÔNG dùng cột "shift" đã lưu - cột đó là dữ liệu rời (bản
  // ghi cũ tự chọn tay, hoặc ghi từ thiết bị lệch múi giờ) nên có thể mâu thuẫn với giờ thực hiện.
  const dayShiftCount = periodJobs.filter((j) => getAutoShift(new Date(j.timestamp)) === 'day').length;
  const nightShiftCount = periodJobs.filter((j) => getAutoShift(new Date(j.timestamp)) === 'night').length;
  const cargoHangCount = periodJobs.filter((j) => j.cargoStatus === 'hang').length;
  const cargoRongCount = periodJobs.filter((j) => j.cargoStatus === 'rong').length;

  // Xu hướng sản lượng theo ngày - lấp đầy các ngày không có dữ liệu bằng 0 để biểu đồ liền mạch.
  const trendData = useMemo(() => {
    const byDate = new Map<string, { day: number; night: number }>();
    let cursor = from;
    while (cursor <= to) {
      byDate.set(cursor, { day: 0, night: 0 });
      cursor = addDaysToDateStr(cursor, 1);
    }
    for (const j of periodJobs) {
      const d = toVNDateStr(j.timestamp);
      const bucket = byDate.get(d);
      if (!bucket) continue;
      if (getAutoShift(new Date(j.timestamp)) === 'day') bucket.day += 1;
      else bucket.night += 1;
    }
    return Array.from(byDate.entries()).map(([date, v]) => ({
      date: formatDateOnly(`${date}T12:00:00Z`).slice(0, 5),
      'Ca ngày': v.day,
      'Ca đêm': v.night,
    }));
  }, [periodJobs, from, to]);

  const operationData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const j of periodJobs) counts.set(j.operation, (counts.get(j.operation) ?? 0) + 1);
    return Array.from(counts.entries())
      .map(([code, value]) => ({ code, name: operations.find((o) => o.code === code)?.label ?? code, value }))
      .sort((a, b) => b.value - a.value);
  }, [periodJobs, operations]);

  const sizeData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const j of periodJobs) counts.set(j.size, (counts.get(j.size) ?? 0) + 1);
    return Array.from(counts.entries())
      .map(([code, value]) => ({ name: sizes.find((s) => s.code === code)?.label ?? code, value }))
      .sort((a, b) => b.value - a.value);
  }, [periodJobs, sizes]);

  const TOP_N = 8;
  const lineData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const j of periodJobs) counts.set(j.line, (counts.get(j.line) ?? 0) + 1);
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, TOP_N).map(([name, value]) => ({ name, value }));
    const restTotal = sorted.slice(TOP_N).reduce((sum, [, v]) => sum + v, 0);
    if (restTotal > 0) top.push({ name: 'Khác', value: restTotal });
    return top;
  }, [periodJobs]);

  const driverData = useMemo(() => {
    const counts = new Map<string, { name: string; value: number }>();
    for (const j of periodJobs) {
      const existing = counts.get(j.driverId);
      if (existing) existing.value += 1;
      else counts.set(j.driverId, { name: j.driverName, value: 1 });
    }
    return Array.from(counts.values())
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
  }, [periodJobs]);

  return (
    <>
      <ManagementPageHeading
        title="Tổng quan"
        section="Vận hành"
        description={`So sánh với kỳ trước: ${previousPeriodLabel}`}
        actions={<DateRangePicker from={from} to={to} onChange={(newFrom, newTo) => { setFrom(newFrom); setTo(newTo); }} />}
      />

      {loading ? (
        <div className="management-panel management-dashboard-state" role="status">
          <Loader2 size={24} className="animate-spin" />
          <p>Đang tải dữ liệu...</p>
        </div>
      ) : loadFailed ? (
        <div className="management-panel management-dashboard-state" role="alert">
          <p>Không thể tải dữ liệu sản lượng.</p>
          <button type="button" className="management-button" onClick={() => setAttempt((previous) => previous + 1)}>Thử lại</button>
        </div>
      ) : (
        <>
          <div className="management-kpis">
            <KpiCard label="Tổng sản lượng" value={FORMAT_NUMBER.format(totalCount)} suffix="công" icon={ChartNoAxesCombined} deltaPct={pctChange(totalCount, prevCount)} colorVar="var(--theme-primary)" />
            <KpiCard label="Trung bình mỗi ngày" value={FORMAT_DECIMAL.format(avgPerDay)} suffix="công/ngày" icon={Activity} colorVar="#087f70" />
            <KpiCard label="Tài xế hoạt động" value={FORMAT_NUMBER.format(activeDrivers)} suffix={`/ ${FORMAT_NUMBER.format(drivers.length)} tài xế`} icon={Users} colorVar="#6848c7" />
            <KpiCard label="Hãng tàu giao dịch" value={FORMAT_NUMBER.format(activeLines)} suffix="hãng" icon={Ship} colorVar="#a85808" />
          </div>

          <div className="management-dashboard-primary">
            <ChartCard title="Sản lượng theo ngày" subtitle="Số công theo ca ngày và ca đêm">
              {totalCount === 0 ? (
                <EmptyChartHint />
              ) : (
                <ResponsiveContainer width="100%" height={286}>
                  <BarChart data={trendData} margin={{ top: 8, right: 8, left: -22, bottom: 0 }} barSize={24}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={{ stroke: '#e2e8f0' }} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e2e8f0' }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" formatter={(label) => <span className="text-slate-600">{label}</span>} />
                    <Bar dataKey="Ca ngày" stackId="shift" fill={SHIFT_DAY_COLOR} isAnimationActive={false} />
                    <Bar dataKey="Ca đêm" stackId="shift" fill={SHIFT_NIGHT_COLOR} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard title="Cơ cấu tác nghiệp">
              {operationData.length === 0 ? (
                <EmptyChartHint />
              ) : (
                <>
                  <div className="management-donut">
                    <ResponsiveContainer width="100%" height={170}>
                      <PieChart>
                        <Pie data={operationData} dataKey="value" nameKey="name" innerRadius={54} outerRadius={76} paddingAngle={operationData.length > 1 ? 3 : 0} stroke="none" isAnimationActive={false}>
                          {operationData.map(({ code }, index) => (
                            <Cell key={code} fill={PALETTE[index % PALETTE.length]} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e2e8f0' }} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="management-donut-total" aria-hidden="true">
                      <strong>{FORMAT_NUMBER.format(totalCount)}</strong>
                      <span>tổng số công</span>
                    </div>
                  </div>
                  <ul className="management-chart-legend">
                    {operationData.map(({ code, name, value }, index) => (
                      <li key={code}>
                        <span className="management-legend-dot" style={{ backgroundColor: PALETTE[index % PALETTE.length] }} />
                        <span>{name}</span>
                        <strong>{FORMAT_NUMBER.format(value)}</strong>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </ChartCard>
          </div>

          <div className="management-dashboard-secondary">
            <MiniSplitCard
              title="Sản lượng theo ca"
              items={[
                { label: 'Ca ngày', value: dayShiftCount, color: SHIFT_DAY_COLOR, icon: Sun },
                { label: 'Ca đêm', value: nightShiftCount, color: '#3973a7', icon: Moon },
              ]}
            />
            <MiniSplitCard
              title="Tình trạng container"
              items={[
                { label: 'Có hàng', value: cargoHangCount, color: CARGO_HANG_COLOR, icon: Package },
                { label: 'Rỗng', value: cargoRongCount, color: CARGO_RONG_COLOR, icon: PackageOpen },
              ]}
            />
          </div>

          {totalCount > 0 && (
          <div className="management-dashboard-secondary">
            <ChartCard title="Cơ cấu theo kích thước container">
              {sizeData.length === 0 ? (
                <EmptyChartHint />
              ) : (
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={sizeData} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                    <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#64748b', fontWeight: 700 }} axisLine={false} tickLine={false} width={56} />
                    <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e2e8f0' }} />
                    <Bar dataKey="value" name="Số công" radius={[0, 4, 4, 0]}>
                      {sizeData.map((_, i) => (
                        <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
            <ChartCard title="Top hãng tàu theo sản lượng">
              {lineData.length === 0 ? (
                <EmptyChartHint />
              ) : (
                <ResponsiveContainer width="100%" height={Math.max(220, lineData.length * 32)}>
                  <BarChart data={lineData} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                    <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#64748b', fontWeight: 700 }} axisLine={false} tickLine={false} width={96} />
                    <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e2e8f0' }} />
                    <Bar dataKey="value" name="Số công" fill="var(--theme-primary)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard title="Top tài xế theo sản lượng">
              {driverData.length === 0 ? (
                <EmptyChartHint />
              ) : (
                <ResponsiveContainer width="100%" height={Math.max(220, driverData.length * 32)}>
                  <BarChart data={driverData} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                    <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#64748b', fontWeight: 700 }} axisLine={false} tickLine={false} width={110} />
                    <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e2e8f0' }} />
                    <Bar dataKey="value" name="Số công" fill="var(--theme-primary)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          )}
        </>
      )}
    </>
  );
}

function EmptyChartHint() {
  return (
    <div className="management-empty-chart">
      <span><BarChart3 size={22} aria-hidden="true" /></span>
      <p>Không có dữ liệu trong khoảng đã chọn</p>
    </div>
  );
}

function MiniSplitCard({
  title, items,
}: {
  title: string;
  items: { label: string; value: number; color: string; icon: React.ComponentType<{ className?: string }> }[];
}) {
  const total = items.reduce((s, i) => s + i.value, 0);
  return (
    <div className="management-panel management-chart-card">
      <h2 className="management-chart-title">{title}</h2>
      <div className="flex h-2.5 rounded-full overflow-hidden bg-slate-100 mb-3">
        {items.map((item, i) => (
          <div
            key={i}
            style={{ width: total > 0 ? `${(item.value / total) * 100}%` : '0%', backgroundColor: item.color }}
          />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {items.map((item, i) => {
          const Icon = item.icon;
          const pct = total > 0 ? ((item.value / total) * 100).toFixed(0) : '0';
          return (
            <div key={i} className="flex items-center gap-2">
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                style={{ backgroundColor: `color-mix(in srgb, ${item.color} 15%, white)`, color: item.color }}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 tabular-nums leading-tight">{item.value} <span className="text-[10px] text-slate-400 font-bold">({pct}%)</span></p>
                <p className="text-xs text-slate-600">{item.label}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
