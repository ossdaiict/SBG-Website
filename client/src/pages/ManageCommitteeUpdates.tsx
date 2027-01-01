import {
  CalendarClock,
  ExternalLink,
  FileText,
  Filter,
  Link2,
  Megaphone,
  Pencil,
  Plus,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { Skeleton } from '../components/ui/skeleton';
import { apiRequest } from '../lib/api';
import { getSocket, SOCKET_EVENTS } from '../lib/socket';
import { toastError, toastSuccess } from '../lib/toast';
import type { CommitteeOption, CommitteeUpdate, User } from '../types';

const EDIT_WINDOW_MS = 3 * 60 * 60 * 1000; // 3 hours

function getRemainingEditMinutes(createdAtIso: string, nowMs: number): number {
  const createdMs = new Date(createdAtIso).getTime();
  if (Number.isNaN(createdMs)) return 0;
  const remainingMs = EDIT_WINDOW_MS - (nowMs - createdMs);
  if (remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / 60_000);
}

function formatRemainingEditLabel(remainingMinutes: number): string {
  if (remainingMinutes >= 60) {
    const hrs = Math.floor(remainingMinutes / 60);
    const mins = remainingMinutes % 60;
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  }
  return `${remainingMinutes}m`;
}

function formatISTDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

interface ManageCommitteeUpdatesProps {
  user: User;
}

const ManageCommitteeUpdates: React.FC<ManageCommitteeUpdatesProps> = ({ user }) => {
  const isAdmin = user.role === 'admin';
  const [allUpdates, setAllUpdates] = useState<CommitteeUpdate[]>([]);
  const [myUpdates, setMyUpdates] = useState<CommitteeUpdate[]>([]);
  const [viewMode, setViewMode] = useState<'all' | 'mine'>('all');
  const [selectedFilterClubId, setSelectedFilterClubId] = useState<string>('all');
  const [committees, setCommittees] = useState<CommitteeOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingUpdate, setEditingUpdate] = useState<CommitteeUpdate | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  // Form state (link-only attachments to keep DB storage lean)
  const [selectedClubId, setSelectedClubId] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [attachmentType, setAttachmentType] = useState<'image' | 'file' | null>(null);

  const loadUpdates = useCallback(async () => {
    try {
      const [publicData, managedData] = await Promise.all([
        apiRequest<CommitteeUpdate[]>('/api/committee-updates?limit=100'),
        apiRequest<CommitteeUpdate[]>('/api/committee-updates/manage'),
      ]);
      setAllUpdates(publicData || []);
      setMyUpdates(managedData || []);
    } catch (err: any) {
      toastError(err?.message || 'Failed to load committee updates');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadCommittees = useCallback(async () => {
    try {
      const data = await apiRequest<CommitteeOption[]>('/api/committee-updates/committees');
      setCommittees(data || []);
    } catch (err) {
      console.error('Failed to load committees:', err);
    }
  }, []);

  useEffect(() => {
    void loadUpdates();
    void loadCommittees();
  }, [loadUpdates, loadCommittees]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleChange = () => {
      void loadUpdates();
    };
    socket.on(SOCKET_EVENTS.COMMITTEE_UPDATES_UPDATED, handleChange);
    return () => {
      socket.off(SOCKET_EVENTS.COMMITTEE_UPDATES_UPDATED, handleChange);
    };
  }, [loadUpdates]);

  const managedIds = useMemo(() => new Set(myUpdates.map((u) => u.id)), [myUpdates]);

  const updates = useMemo(() => {
    const base = isAdmin || viewMode === 'all' ? allUpdates : myUpdates;
    if (viewMode === 'mine' && !isAdmin) return base;
    if (selectedFilterClubId === 'all') return base;
    return base.filter((u) => u.club_id === selectedFilterClubId);
  }, [isAdmin, viewMode, allUpdates, myUpdates, selectedFilterClubId]);

  const resetForm = () => {
    setEditingUpdate(null);
    setSelectedClubId(committees[0]?.id || '');
    setTitle('');
    setContent('');
    setAttachmentUrl('');
    setAttachmentName('');
    setAttachmentType(null);
  };

  const openCreateDialog = () => {
    resetForm();
    setIsDialogOpen(true);
  };

  const openEditDialog = (item: CommitteeUpdate) => {
    setEditingUpdate(item);
    setSelectedClubId(item.club_id);
    setTitle(item.title);
    setContent(item.content);
    setAttachmentUrl(item.attachment_url && !item.attachment_url.startsWith('data:') ? item.attachment_url : '');
    setAttachmentName(item.attachment_name || '');
    setAttachmentType(item.attachment_type || null);
    setIsDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    const trimmedUrl = attachmentUrl.trim();

    if (!trimmedTitle) {
      toastError('Please enter a title.');
      return;
    }
    if (!trimmedContent) {
      toastError('Please enter update content.');
      return;
    }
    if (isAdmin && !editingUpdate && !selectedClubId) {
      toastError('Please select a committee or body.');
      return;
    }
    if (trimmedUrl) {
      try {
        const parsed = new URL(trimmedUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          toastError('Attachment link must start with http:// or https://');
          return;
        }
      } catch {
        toastError('Please enter a valid external URL.');
        return;
      }
    }

    const payload = {
      ...(isAdmin && !editingUpdate ? { club_id: selectedClubId } : {}),
      title: trimmedTitle,
      content: trimmedContent,
      attachment_url: trimmedUrl || null,
      attachment_name: trimmedUrl ? attachmentName.trim() || null : null,
      attachment_type: trimmedUrl ? attachmentType : null,
    };

    setIsSaving(true);
    try {
      if (editingUpdate) {
        await apiRequest(`/api/committee-updates/${editingUpdate.id}`, {
          method: 'PUT',
          body: payload,
        });
        toastSuccess('Committee update saved');
      } else {
        await apiRequest('/api/committee-updates', {
          method: 'POST',
          body: payload,
        });
        toastSuccess('Committee update published');
      }
      setIsDialogOpen(false);
      resetForm();
      await loadUpdates();
    } catch (err: any) {
      toastError(err?.message || 'Failed to save update');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-textPrimary flex items-center gap-2.5">
            <Megaphone className="h-7 w-7 text-brand shrink-0" />
            <span>Committee Updates</span>
          </h1>
          <p className="mt-1 text-sm text-textSecondary">
            {isAdmin
              ? 'Publish and review student-facing updates from committees, SBG, and EC. Updates can only be edited within 3 hours of posting and are automatically cleared after 1 year.'
              : 'Share ongoing work, progress, meeting takeaways, and important developments with students.'}
          </p>
        </div>

        <Button
          onClick={openCreateDialog}
          disabled={isAdmin && committees.length === 0}
          className="w-full sm:w-auto h-11 sm:h-10 rounded-xl bg-brand hover:bg-brand/90 text-white cursor-pointer shrink-0 justify-center"
        >
          <Plus className="h-4 w-4 mr-2" />
          Publish Update
        </Button>
      </div>

      {isAdmin && committees.length === 0 && !isLoading && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-300">
          No committee or official body accounts exist yet. Add one under{' '}
          <Link to="/admin/clubs" className="font-semibold underline">
            Clubs
          </Link>{' '}
          with organization type &ldquo;committee&rdquo; or &ldquo;other&rdquo; (for SBG/EC).
        </div>
      )}

      {/* Controls: View toggle (committees) + Committee filter dropdown */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {!isAdmin ? (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <Button
              type="button"
              size="sm"
              variant={viewMode === 'all' ? 'default' : 'outline'}
              onClick={() => setViewMode('all')}
              className={
                viewMode === 'all'
                  ? 'flex-1 sm:flex-initial justify-center h-9 rounded-full bg-brand text-white hover:bg-brand/90 cursor-pointer'
                  : 'flex-1 sm:flex-initial justify-center h-9 rounded-full border-borderSoft cursor-pointer'
              }
            >
              All Updates ({allUpdates.length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={viewMode === 'mine' ? 'default' : 'outline'}
              onClick={() => setViewMode('mine')}
              className={
                viewMode === 'mine'
                  ? 'flex-1 sm:flex-initial justify-center h-9 rounded-full bg-brand text-white hover:bg-brand/90 cursor-pointer'
                  : 'flex-1 sm:flex-initial justify-center h-9 rounded-full border-borderSoft cursor-pointer'
              }
            >
              My Committee ({myUpdates.length})
            </Button>
          </div>
        ) : (
          <div />
        )}

        {(isAdmin || viewMode === 'all') && committees.length > 0 && (
          <div className="w-full sm:w-72">
            <Select value={selectedFilterClubId} onValueChange={setSelectedFilterClubId}>
              <SelectTrigger className="h-10 rounded-xl bg-card border-borderSoft">
                <div className="flex items-center gap-2 truncate">
                  <Filter className="h-4 w-4 text-textMuted shrink-0" />
                  <SelectValue placeholder="Filter by committee" />
                </div>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Committees &amp; Bodies</SelectItem>
                {committees.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {/* List */}
      {isLoading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="rounded-2xl border border-borderSoft bg-card p-5 space-y-3">
              <Skeleton className="h-5 w-1/3" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-16 w-full" />
            </div>
          ))}
        </div>
      ) : updates.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-borderSoft bg-card/50 p-12 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand/10 text-brand">
            <Megaphone className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-semibold text-textPrimary">No updates found</h2>
          <p className="mt-1 text-sm text-textMuted max-w-md mx-auto">
            {selectedFilterClubId !== 'all'
              ? 'No updates have been published by the selected committee/body yet.'
              : 'Keep students informed by posting your first update about current initiatives, inspections, or meeting outcomes.'}
          </p>
          {selectedFilterClubId === 'all' ? (
            <Button
              onClick={openCreateDialog}
              disabled={isAdmin && committees.length === 0}
              className="mt-4 rounded-xl bg-brand hover:bg-brand/90 text-white cursor-pointer"
            >
              <Plus className="h-4 w-4 mr-2" />
              Publish First Update
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedFilterClubId('all')}
              className="mt-4 rounded-xl cursor-pointer"
            >
              Show All
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {updates.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-borderSoft bg-card p-4 sm:p-5 shadow-sm hover:border-brand/30 transition-colors overflow-hidden"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    <Badge
                      variant="outline"
                      className="border-brand/25 bg-brand/5 text-brand text-xs font-semibold"
                    >
                      {item.committee_name}
                    </Badge>
                    <span className="inline-flex items-center gap-1 text-xs text-textMuted">
                      <CalendarClock className="h-3.5 w-3.5" />
                      {formatISTDateTime(item.created_at)} IST
                      {item.tenure_label && <span>· {item.tenure_label}</span>}
                    </span>
                  </div>
                  <h2 className="text-base sm:text-lg font-bold text-textPrimary leading-snug break-words">{item.title}</h2>
                  <p className="mt-2 text-sm text-textSecondary whitespace-pre-line leading-relaxed break-words">
                    {item.content}
                  </p>

                  {item.attachment_url && item.attachment_type === 'image' && (
                    <div className="mt-3">
                      <img
                        src={item.attachment_url}
                        alt={item.attachment_name || item.title}
                        className="max-h-56 rounded-xl border border-borderSoft object-cover"
                      />
                    </div>
                  )}

                  {item.attachment_url && item.attachment_type === 'file' && (
                    <div className="mt-3">
                      <a
                        href={item.attachment_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex w-full sm:w-auto max-w-full items-center gap-2 rounded-lg border border-borderSoft bg-hoverSoft/50 px-3 py-2 sm:py-1.5 text-xs font-medium text-textPrimary hover:bg-hoverSoft"
                      >
                        <FileText className="h-3.5 w-3.5 text-brand shrink-0" />
                        <span className="truncate min-w-0 flex-1">{item.attachment_name || 'Attached link'}</span>
                        <ExternalLink className="h-3 w-3 text-textMuted shrink-0" />
                      </a>
                    </div>
                  )}
                </div>

                {(isAdmin || managedIds.has(item.id)) && (() => {
                  const remainingEditMin = getRemainingEditMinutes(item.created_at, nowMs);
                  if (remainingEditMin <= 0) return null;
                  return (
                    <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openEditDialog(item)}
                        title={`Editable for ~${formatRemainingEditLabel(remainingEditMin)} more`}
                        className="w-full sm:w-auto justify-center h-9 rounded-lg border-borderSoft cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5 mr-1.5" />
                        Edit ({formatRemainingEditLabel(remainingEditMin)})
                      </Button>
                    </div>
                  );
                })()}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Dialog */}
      <Dialog
        open={isDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setIsDialogOpen(false);
            resetForm();
          }
        }}
      >
        <DialogContent className="w-[95vw] sm:max-w-xl max-h-[90dvh] overflow-y-auto bg-card border-borderSoft rounded-2xl p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>{editingUpdate ? 'Edit Committee Update' : 'Publish Committee Update'}</DialogTitle>
            <DialogDescription>
              Updates appear publicly to all students, committees, and admins. You can edit an update within 3 hours of posting; updates older than 1 year are automatically deleted.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4 mt-2">
            {isAdmin && !editingUpdate && (
              <div className="space-y-1.5">
                <Label htmlFor="committee-select">Committee / Body (Committees, SBG, EC)</Label>
                <Select value={selectedClubId} onValueChange={setSelectedClubId}>
                  <SelectTrigger id="committee-select" className="rounded-xl">
                    <SelectValue placeholder="Select a committee or official body" />
                  </SelectTrigger>
                  <SelectContent>
                    {committees.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="update-title">Title</Label>
              <Input
                id="update-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Weekly Update — Food Quality Inspection"
                maxLength={200}
                className="rounded-xl"
                required
              />
              <p className="text-[11px] text-textMuted text-right">{title.length}/200</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="update-content">Update Content</Label>
              <textarea
                id="update-content"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={
                  'The committee is currently working on...\n\nKey developments and takeaways for students...'
                }
                rows={6}
                maxLength={10000}
                required
                className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm text-textPrimary placeholder:text-textMuted focus:outline-none focus:ring-2 focus:ring-brand/40 resize-y"
              />
            </div>

            {/* Optional External Link Only */}
            <div className="space-y-2">
              <Label htmlFor="update-link" className="inline-flex items-center gap-1.5">
                <Link2 className="h-3.5 w-3.5 text-brand" />
                Optional Attachment Link
              </Label>
              <Input
                id="update-link"
                type="url"
                value={attachmentUrl}
                onChange={(e) => {
                  const val = e.target.value;
                  setAttachmentUrl(val);
                  const isImg = /\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(val.trim());
                  setAttachmentType(val.trim() ? (isImg ? 'image' : 'file') : null);
                }}
                placeholder="https://drive.google.com/... or image URL"
                maxLength={2048}
                className="rounded-xl"
              />
              <Input
                type="text"
                value={attachmentName}
                onChange={(e) => setAttachmentName(e.target.value)}
                placeholder="Optional link label (e.g., Inspection Summary PDF)"
                maxLength={255}
                className="rounded-xl"
              />
            </div>

            <DialogFooter className="pt-2 flex flex-col-reverse sm:flex-row gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIsDialogOpen(false);
                  resetForm();
                }}
                className="w-full sm:w-auto h-11 sm:h-10 rounded-xl cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSaving}
                className="w-full sm:w-auto h-11 sm:h-10 rounded-xl bg-brand hover:bg-brand/90 text-white cursor-pointer"
              >
                {isSaving
                  ? 'Saving...'
                  : editingUpdate
                  ? 'Save Changes'
                  : 'Publish Update'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ManageCommitteeUpdates;
