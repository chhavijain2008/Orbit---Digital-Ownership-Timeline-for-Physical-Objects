import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Plus,
  ShieldCheck,
  Trash2,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useOrbit } from '../context/OrbitContext';
import {
  MaintenanceRecord,
  MaintenanceSchedule,
  ObjectWarranty,
  PhysicalObject,
} from '../types/orbit';
import {
  computeScheduleStatus,
  computeWarrantyStatus,
  deleteMaintenanceSchedule,
  deleteWarranty,
  isSafeHttpUrl,
  listMaintenanceRecords,
  listMaintenanceSchedules,
  listWarranties,
  saveMaintenanceRecord,
  saveMaintenanceSchedule,
  saveWarranty,
} from '../services/advancedOrbitService';

interface MaintenanceWarrantyPanelProps {
  object: PhysicalObject;
  onDataChanged?: () => void;
}

function addDaysToDateStr(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addMonthsToDateStr(dateStr: string, months: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export const MaintenanceWarrantyPanel: React.FC<MaintenanceWarrantyPanelProps> = ({
  object,
  onDataChanged,
}) => {
  const { currentWallet, recordLifecycleEvent } = useOrbit();

  const [warranties, setWarranties] = useState<ObjectWarranty[]>([]);
  const [schedules, setSchedules] = useState<MaintenanceSchedule[]>([]);
  const [records, setRecords] = useState<MaintenanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Warranty form
  const [showWarrantyForm, setShowWarrantyForm] = useState(false);
  const [manufacturer, setManufacturer] = useState(object.brand || '');
  const [policyNumber, setPolicyNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [durationMonths, setDurationMonths] = useState(24);
  const [coverageNotes, setCoverageNotes] = useState('');
  const [documentUrl, setDocumentUrl] = useState('');

  // Schedule form
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [category, setCategory] = useState<MaintenanceSchedule['category']>('INSPECTION');
  const [recurringDays, setRecurringDays] = useState(180);
  const [nextDueDate, setNextDueDate] = useState(() => addDaysToDateStr(new Date().toISOString().slice(0, 10), 30));
  const [scheduleNotes, setScheduleNotes] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [ws, ss, rs] = await Promise.all([
        listWarranties(object.id),
        listMaintenanceSchedules(object.id),
        listMaintenanceRecords(object.id),
      ]);
      setWarranties(ws);
      setSchedules(ss);
      setRecords(rs);
    } catch (err: any) {
      setError(err?.message || 'Unable to load maintenance and warranty records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [object.id]);

  const handleSaveWarranty = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (documentUrl.trim() && !isSafeHttpUrl(documentUrl.trim())) {
      setError('Supporting document URL must start with https:// or http://.');
      return;
    }
    const expiryDate = addMonthsToDateStr(purchaseDate, Number(durationMonths) || 12);
    const now = new Date().toISOString();
    const w: ObjectWarranty = {
      id: `war-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      objectId: object.id,
      orbitId: object.orbitId,
      manufacturer: manufacturer.trim() || object.brand,
      policyNumber: policyNumber.trim(),
      purchaseDate,
      durationMonths: Number(durationMonths) || 12,
      expiryDate,
      coverageNotes: coverageNotes.trim() || undefined,
      documentUrl: documentUrl.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await saveWarranty(w);
      setWarranties(prev => [w, ...prev]);
      setShowWarrantyForm(false);
      setPolicyNumber('');
      setCoverageNotes('');
      setDocumentUrl('');
      setSuccess(`Warranty registered through ${expiryDate}.`);
      onDataChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Failed to save warranty.');
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (!taskTitle.trim()) return;
    const now = new Date().toISOString();
    const s: MaintenanceSchedule = {
      id: `ms-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      objectId: object.id,
      orbitId: object.orbitId,
      taskTitle: taskTitle.trim(),
      category,
      recurringIntervalDays: Number(recurringDays) || 0,
      nextDueDate,
      notes: scheduleNotes.trim() || undefined,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await saveMaintenanceSchedule(s);
      setSchedules(prev => [...prev, s].sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate)));
      setShowScheduleForm(false);
      setTaskTitle('');
      setScheduleNotes('');
      setSuccess('Maintenance schedule added.');
      onDataChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Failed to save maintenance schedule.');
    }
  };

  const handleMarkComplete = async (s: MaintenanceSchedule) => {
    setError(null);
    setSuccess(null);
    const today = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    try {
      const rec: MaintenanceRecord = {
        id: `mr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        objectId: object.id,
        orbitId: object.orbitId,
        scheduleId: s.id,
        taskTitle: s.taskTitle,
        performedBy: currentWallet.name,
        performedByAddress: currentWallet.address,
        completedDate: nowIso,
        notes: s.notes || 'Completed scheduled maintenance task.',
        createdAt: nowIso,
      };
      await saveMaintenanceRecord(rec);
      setRecords(prev => [rec, ...prev]);

      // Log to object passport timeline using existing OrbitContext method
      try {
        await recordLifecycleEvent(object.id, {
          type: 'MAINTENANCE',
          title: s.taskTitle,
          description: rec.notes,
          serviceCenter: currentWallet.name,
        });
      } catch {
        // Non-blocking if wallet/contract offline
      }

      if (s.recurringIntervalDays > 0) {
        const updatedSchedule: MaintenanceSchedule = {
          ...s,
          lastCompletedDate: today,
          nextDueDate: addDaysToDateStr(today, s.recurringIntervalDays),
          updatedAt: nowIso,
        };
        await saveMaintenanceSchedule(updatedSchedule);
        setSchedules(prev =>
          prev
            .map(item => (item.id === s.id ? updatedSchedule : item))
            .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))
        );
        setSuccess(`Completed "${s.taskTitle}". Next due date updated to ${updatedSchedule.nextDueDate}.`);
      } else {
        const updatedSchedule: MaintenanceSchedule = {
          ...s,
          lastCompletedDate: today,
          active: false,
          updatedAt: nowIso,
        };
        await saveMaintenanceSchedule(updatedSchedule);
        setSchedules(prev => prev.map(item => (item.id === s.id ? updatedSchedule : item)));
        setSuccess(`Completed one-time task "${s.taskTitle}" and logged to timeline.`);
      }
      onDataChanged?.();
    } catch (err: any) {
      setError(err?.message || 'Could not mark maintenance complete.');
    }
  };

  const handleDeleteWarranty = async (id: string) => {
    await deleteWarranty(id);
    setWarranties(prev => prev.filter(w => w.id !== id));
    onDataChanged?.();
  };

  const handleDeleteSchedule = async (id: string) => {
    await deleteMaintenanceSchedule(id);
    setSchedules(prev => prev.filter(s => s.id !== id));
    onDataChanged?.();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="p-5 rounded-2xl bg-[#180622]/90 border border-pink-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-cyan-400" />
            <h2 className="text-lg font-extrabold text-white">Smart Maintenance &amp; Warranty Manager</h2>
          </div>
          <p className="text-xs text-slate-300 mt-0.5">
            Track warranty expiry, schedule recurring care, and automatically log completed maintenance onto the object&apos;s lifecycle timeline.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowWarrantyForm(v => !v)}
            className="px-3.5 py-2 text-xs font-bold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white rounded-xl cursor-pointer flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-400" />
            <span>Add Warranty</span>
          </button>
          <button
            type="button"
            onClick={() => setShowScheduleForm(v => !v)}
            className="px-3.5 py-2 text-xs font-bold bg-gradient-to-r from-[#d94680] to-[#be2b65] text-white rounded-xl cursor-pointer flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Schedule</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/60 text-xs text-rose-200 flex items-center gap-2">
          <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/60 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* Warranty Form */}
      {showWarrantyForm && (
        <form onSubmit={handleSaveWarranty} className="p-5 rounded-2xl bg-[#120419] border border-emerald-500/30 space-y-3">
          <h3 className="text-sm font-bold text-white">Register Warranty Coverage</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <input
              type="text"
              value={manufacturer}
              onChange={e => setManufacturer(e.target.value)}
              placeholder="Manufacturer"
              className="px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
              required
            />
            <input
              type="text"
              value={policyNumber}
              onChange={e => setPolicyNumber(e.target.value)}
              placeholder="Policy / Plan Number"
              className="px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-700 rounded-lg text-white"
            />
            <input
              type="date"
              value={purchaseDate}
              onChange={e => setPurchaseDate(e.target.value)}
              className="px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
              required
            />
            <input
              type="number"
              min={1}
              max={240}
              value={durationMonths}
              onChange={e => setDurationMonths(Number(e.target.value))}
              placeholder="Duration (months)"
              className="px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
              required
            />
          </div>
          <input
            type="url"
            value={documentUrl}
            onChange={e => setDocumentUrl(e.target.value)}
            placeholder="Optional proof/document URL (https://...)"
            className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
          />
          <textarea
            value={coverageNotes}
            onChange={e => setCoverageNotes(e.target.value)}
            rows={2}
            placeholder="Coverage terms & exclusions..."
            className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowWarrantyForm(false)} className="px-3 py-1.5 text-xs bg-slate-800 text-slate-300 rounded-lg cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 text-xs font-bold bg-emerald-400 text-slate-950 rounded-lg cursor-pointer">
              Save Warranty
            </button>
          </div>
        </form>
      )}

      {/* Schedule Form */}
      {showScheduleForm && (
        <form onSubmit={handleSaveSchedule} className="p-5 rounded-2xl bg-[#120419] border border-pink-500/30 space-y-3">
          <h3 className="text-sm font-bold text-white">Add Maintenance Schedule</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <input
              type="text"
              value={taskTitle}
              onChange={e => setTaskTitle(e.target.value)}
              placeholder="Task (e.g., Sensor Cleaning)"
              className="md:col-span-2 px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
              required
            />
            <select
              value={category}
              onChange={e => setCategory(e.target.value as MaintenanceSchedule['category'])}
              className="px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
            >
              <option value="CLEANING">Cleaning</option>
              <option value="CALIBRATION">Calibration</option>
              <option value="BATTERY">Battery</option>
              <option value="INSPECTION">Inspection</option>
              <option value="SOFTWARE_FIRMWARE">Firmware / Software</option>
              <option value="PARTS_SERVICE">Parts Service</option>
              <option value="OTHER">Other</option>
            </select>
            <input
              type="number"
              min={0}
              max={3650}
              value={recurringDays}
              onChange={e => setRecurringDays(Number(e.target.value))}
              placeholder="Repeat days (0 = once)"
              className="px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Next Due Date</label>
              <input
                type="date"
                value={nextDueDate}
                onChange={e => setNextDueDate(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10px] text-slate-400 mb-1">Care Instructions / Notes</label>
              <input
                type="text"
                value={scheduleNotes}
                onChange={e => setScheduleNotes(e.target.value)}
                placeholder="Instructions or service lab notes..."
                className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowScheduleForm(false)} className="px-3 py-1.5 text-xs bg-slate-800 text-slate-300 rounded-lg cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 text-xs font-bold bg-pink-500 text-white rounded-lg cursor-pointer">
              Save Schedule
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="p-6 text-center text-xs text-slate-400 rounded-xl bg-slate-950/60 border border-slate-800">
          Loading maintenance &amp; warranty data…
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Warranties */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Warranty Coverage ({warranties.length})</span>
            </h3>
            {warranties.length === 0 ? (
              <div className="p-5 text-xs text-slate-400 bg-slate-950/50 border border-slate-800 rounded-xl">
                No warranties registered yet for {object.orbitId}.
              </div>
            ) : (
              warranties.map(w => {
                const { status, daysRemaining } = computeWarrantyStatus(w.expiryDate);
                return (
                  <div key={w.id} className="p-4 rounded-2xl bg-[#180622]/85 border border-pink-500/20 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-white">{w.manufacturer}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                              status === 'ACTIVE'
                                ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-500/40'
                                : status === 'EXPIRING_SOON'
                                ? 'bg-amber-950/70 text-amber-300 border border-amber-500/40'
                                : 'bg-rose-950/70 text-rose-300 border border-rose-500/40'
                            }`}
                          >
                            {status.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          Policy: {w.policyNumber || 'N/A'} · Purchased {w.purchaseDate}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteWarranty(w.id)}
                        className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                        title="Delete warranty"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="text-xs font-mono text-cyan-300">
                      Expires {w.expiryDate} ({daysRemaining >= 0 ? `${daysRemaining} day(s) remaining` : `Expired ${Math.abs(daysRemaining)}d ago`})
                    </div>
                    {w.coverageNotes && <p className="text-xs text-slate-300">{w.coverageNotes}</p>}
                    {w.documentUrl && isSafeHttpUrl(w.documentUrl) && (
                      <a href={w.documentUrl} target="_blank" rel="noreferrer" className="text-[11px] text-cyan-400 hover:underline">
                        View Warranty Document →
                      </a>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Schedules */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Wrench className="w-4 h-4 text-amber-400" />
              <span>Maintenance Schedules ({schedules.length})</span>
            </h3>
            {schedules.length === 0 ? (
              <div className="p-5 text-xs text-slate-400 bg-slate-950/50 border border-slate-800 rounded-xl">
                No maintenance tasks scheduled yet.
              </div>
            ) : (
              schedules.map(s => {
                const { status, daysUntilDue } = computeScheduleStatus(s.nextDueDate);
                return (
                  <div key={s.id} className="p-4 rounded-2xl bg-[#180622]/85 border border-pink-500/20 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-white">{s.taskTitle}</span>
                          {s.active ? (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                                status === 'OVERDUE'
                                  ? 'bg-rose-950/70 text-rose-300 border border-rose-500/50'
                                  : status === 'DUE_SOON'
                                  ? 'bg-amber-950/70 text-amber-300 border border-amber-500/50'
                                  : 'bg-cyan-950/70 text-cyan-300 border border-cyan-500/40'
                              }`}
                            >
                              {status === 'OVERDUE' && <AlertTriangle className="w-2.5 h-2.5 inline mr-1" />}
                              {status.replace(/_/g, ' ')}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-800 text-slate-400">
                              DONE
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {s.category} · {s.recurringIntervalDays > 0 ? `Every ${s.recurringIntervalDays} days` : 'One-time'} · Due {s.nextDueDate} (
                          {daysUntilDue >= 0 ? `in ${daysUntilDue}d` : `${Math.abs(daysUntilDue)}d overdue`})
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteSchedule(s.id)}
                        className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                        title="Delete schedule"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {s.notes && <p className="text-xs text-slate-300">{s.notes}</p>}
                    {s.active && (
                      <button
                        type="button"
                        onClick={() => handleMarkComplete(s)}
                        className="px-3 py-1.5 text-[11px] font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg cursor-pointer"
                      >
                        Mark Complete &amp; Log to Timeline
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Completed History */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Completed Maintenance History ({records.length})
        </h3>
        {records.length === 0 ? (
          <div className="text-xs text-slate-500">No completed maintenance entries logged yet.</div>
        ) : (
          <div className="space-y-2">
            {records.map(r => (
              <div
                key={r.id}
                className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-bold text-white flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{r.taskTitle}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Performed by {r.performedBy} · {r.notes}
                  </div>
                </div>
                <span className="text-[10px] font-mono text-slate-500">
                  {new Date(r.completedDate).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
