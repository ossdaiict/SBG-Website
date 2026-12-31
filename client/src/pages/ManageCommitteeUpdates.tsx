import {
  CalendarClock,
  ExternalLink,
  FileText,
  ImagePlus,
  Link2,
  Megaphone,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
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

const MAX_FILE_BYTES = 3 * 1024 * 1024; // 3 MB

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
  const [committees, setCommittees] = useState<CommitteeOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingUpdate, setEditingUpdate] = useState<CommitteeUpdate | null>(null);
  const [deletingUpdate, setDeletingUpdate] = useState<CommitteeUpdate | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Form state
  const [selectedClubId, setSelectedClubId] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [attachmentMode, setAttachmentMode] = useState<'none' | 'upload' | 'link'>('none');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [attachmentType, setAttachmentType] = useState<'image' | 'file' | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const managedIds = React.useMemo(() => new Set(myUpdates.map((u) => u.id)), [myUpdates]);
  const updates = isAdmin || viewMode === 'all' ? allUpdates : myUpdates;

  const loadCommittees = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const data = await apiRequest<CommitteeOption[]>('/api/committee-updates/committees');
      setCommittees(data || []);
    } catch (err) {
      console.error('Failed to load committees:', err);
    }
  }, [isAdmin]);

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

  const resetForm = () => {
    setEditingUpdate(null);
    setSelectedClubId(committees[0]?.id || '');
    setTitle('');
    setContent('');
    setAttachmentMode('none');
    setAttachmentUrl('');
    setAttachmentName('');
    setAttachmentType(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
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
    if (item.attachment_url) {
      setAttachmentUrl(item.attachment_url);
      setAttachmentName(item.attachment_name || '');
      setAttachmentType(item.attachment_type || null);
      setAttachmentMode(item.attachment_url.startsWith('data:') ? 'upload' : 'link');
    } else {
      setAttachmentMode('none');
      setAttachmentUrl('');
      setAttachmentName('');
      setAttachmentType(null);
    }
    setIsDialogOpen(true);
  };

  const clearAttachment = () => {
    setAttachmentUrl('');
    setAttachmentName('');
    setAttachmentType(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isAllowedImage = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type);
    const isPdf = file.type === 'application/pdf';

    if (!isAllowedImage && !isPdf) {
      toastError('Please upload a PNG, JPEG, WebP, GIF image, or PDF document.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      toastError('File must be 3 MB or smaller. For larger files, paste an external link.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      setAttachmentUrl(result);
      setAttachmentName(file.name);
      setAttachmentType(isAllowedImage ? 'image' : 'file');
    };
    reader.onerror = () => {
      toastError('Failed to read selected file.');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();

    if (!trimmedTitle) {
      toastError('Please enter a title.');
      return;
    }
    if (!trimmedContent) {
      toastError('Please enter update content.');
      return;
    }
    if (isAdmin && !editingUpdate && !selectedClubId) {
      toastError('Please select a committee.');
      return;
    }

    const payload = {
      ...(isAdmin && !editingUpdate ? { club_id: selectedClubId } : {}),
      title: trimmedTitle,
      content: trimmedContent,
      attachment_url: attachmentMode === 'none' ? null : attachmentUrl.trim() || null,
      attachment_name: attachmentMode === 'none' ? null : attachmentName.trim() || null,
      attachment_type: attachmentMode === 'none' || !attachmentUrl.trim() ? null : attachmentType,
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

  const handleDelete = async () => {
    if (!deletingUpdate) return;
    setIsDeleting(true);
    try {
      await apiRequest(`/api/committee-updates/${deletingUpdate.id}`, {
        method: 'DELETE',
      });
      toastSuccess('Committee update deleted');
      setDeletingUpdate(null);
      await loadUpdates();
    } catch (err: any) {
      toastError(err?.message || 'Failed to delete update');
    } finally {
      setIsDeleting(false);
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
              ? 'Publish, review, or remove student-facing updates from committees.'
              : 'Share ongoing work, progress, meeting takeaways, and important developments with students.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Button asChild variant="outline" className="rounded-xl border-borderSoft">
            <Link to="/committee-updates">
              <ExternalLink className="h-4 w-4 mr-2" />
              View Public Feed
            </Link>
          </Button>
          <Button
            onClick={openCreateDialog}
            disabled={isAdmin && committees.length === 0}
            className="rounded-xl bg-brand hover:bg-brand/90 text-white cursor-pointer"
          >
            <Plus className="h-4 w-4 mr-2" />
            Publish Update
          </Button>
        </div>
      </div>

      {isAdmin && committees.length === 0 && !isLoading && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-300">
          No committee accounts exist yet. Add a club with organization type &ldquo;committee&rdquo; under{' '}
          <Link to="/admin/clubs" className="font-semibold underline">
            Clubs
          </Link>{' '}
          to publish updates.
        </div>
      )}

      {!isAdmin && (
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={viewMode === 'all' ? 'default' : 'outline'}
            onClick={() => setViewMode('all')}
            className={viewMode === 'all' ? 'rounded-full bg-brand text-white hover:bg-brand/90 cursor-pointer' : 'rounded-full border-borderSoft cursor-pointer'}
          >
            All Committees ({allUpdates.length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={viewMode === 'mine' ? 'default' : 'outline'}
            onClick={() => setViewMode('mine')}
            className={viewMode === 'mine' ? 'rounded-full bg-brand text-white hover:bg-brand/90 cursor-pointer' : 'rounded-full border-borderSoft cursor-pointer'}
          >
            My Committee ({myUpdates.length})
          </Button>
        </div>
      )}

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
          <h2 className="text-lg font-semibold text-textPrimary">No updates published yet</h2>
          <p className="mt-1 text-sm text-textMuted max-w-md mx-auto">
            Keep students informed by posting your first update about current initiatives, inspections, or meeting outcomes.
          </p>
          <Button
            onClick={openCreateDialog}
            disabled={isAdmin && committees.length === 0}
            className="mt-4 rounded-xl bg-brand hover:bg-brand/90 text-white cursor-pointer"
          >
            <Plus className="h-4 w-4 mr-2" />
            Publish First Update
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {updates.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-borderSoft bg-card p-5 shadow-sm hover:border-brand/30 transition-colors"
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
                  <h2 className="text-lg font-bold text-textPrimary leading-snug">{item.title}</h2>
                  <p className="mt-2 text-sm text-textSecondary whitespace-pre-line leading-relaxed">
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
                        className="inline-flex items-center gap-2 rounded-lg border border-borderSoft bg-hoverSoft/50 px-3 py-1.5 text-xs font-medium text-textPrimary hover:bg-hoverSoft"
                      >
                        <FileText className="h-3.5 w-3.5 text-brand" />
                        <span>{item.attachment_name || 'Attached file'}</span>
                      </a>
                    </div>
                  )}
                </div>

                {(isAdmin || managedIds.has(item.id)) && (
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openEditDialog(item)}
                      className="rounded-lg border-borderSoft cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5 mr-1.5" />
                      Edit
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDeletingUpdate(item)}
                      className="rounded-lg border-borderSoft text-error hover:text-error hover:bg-error/10 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                      Delete
                    </Button>
                  </div>
                )}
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
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto bg-card border-borderSoft">
          <DialogHeader>
            <DialogTitle>{editingUpdate ? 'Edit Committee Update' : 'Publish Committee Update'}</DialogTitle>
            <DialogDescription>
              Updates published here appear publicly on the student Committee Updates feed.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4 mt-2">
            {isAdmin && !editingUpdate && (
              <div className="space-y-1.5">
                <Label htmlFor="committee-select">Committee</Label>
                <Select value={selectedClubId} onValueChange={setSelectedClubId}>
                  <SelectTrigger id="committee-select" className="rounded-xl">
                    <SelectValue placeholder="Select a committee" />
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

            {/* Optional Attachment */}
            <div className="space-y-2">
              <Label>Optional Image or Attachment</Label>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={attachmentMode === 'none' ? 'default' : 'outline'}
                  className="rounded-lg cursor-pointer"
                  onClick={() => {
                    setAttachmentMode('none');
                    clearAttachment();
                  }}
                >
                  None
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={attachmentMode === 'upload' ? 'default' : 'outline'}
                  className="rounded-lg cursor-pointer"
                  onClick={() => {
                    setAttachmentMode('upload');
                    if (!attachmentUrl.startsWith('data:')) clearAttachment();
                  }}
                >
                  <ImagePlus className="h-3.5 w-3.5 mr-1.5" />
                  Upload Image / PDF
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={attachmentMode === 'link' ? 'default' : 'outline'}
                  className="rounded-lg cursor-pointer"
                  onClick={() => {
                    setAttachmentMode('link');
                    if (attachmentUrl.startsWith('data:')) clearAttachment();
                  }}
                >
                  <Link2 className="h-3.5 w-3.5 mr-1.5" />
                  External Link
                </Button>
              </div>

              {attachmentMode === 'upload' && (
                <div className="space-y-2 pt-1">
                  <Input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                    onChange={handleFileChange}
                    className="rounded-xl cursor-pointer"
                  />
                  <p className="text-[11px] text-textMuted">
                    PNG, JPEG, WebP, GIF, or PDF (max 3 MB).
                  </p>
                  {attachmentUrl && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-borderSoft bg-hoverSoft/40 px-3 py-2 text-xs">
                      <span className="inline-flex items-center gap-2 truncate">
                        <Paperclip className="h-3.5 w-3.5 text-brand shrink-0" />
                        <span className="truncate">{attachmentName || 'Uploaded file'}</span>
                      </span>
                      <button
                        type="button"
                        onClick={clearAttachment}
                        className="text-textMuted hover:text-error cursor-pointer"
                        aria-label="Remove attachment"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {attachmentMode === 'link' && (
                <div className="space-y-2 pt-1">
                  <Input
                    type="url"
                    value={attachmentUrl}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAttachmentUrl(val);
                      const isImg = /\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(val.trim());
                      setAttachmentType(isImg ? 'image' : 'file');
                    }}
                    placeholder="https://example.com/report.pdf or image URL"
                    className="rounded-xl"
                  />
                  <Input
                    type="text"
                    value={attachmentName}
                    onChange={(e) => setAttachmentName(e.target.value)}
                    placeholder="Optional label (e.g., Inspection Summary PDF)"
                    maxLength={255}
                    className="rounded-xl"
                  />
                </div>
              )}
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIsDialogOpen(false);
                  resetForm();
                }}
                className="rounded-xl cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSaving}
                className="rounded-xl bg-brand hover:bg-brand/90 text-white cursor-pointer"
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

      {/* Delete Confirmation */}
      <Dialog open={Boolean(deletingUpdate)} onOpenChange={(open) => !open && setDeletingUpdate(null)}>
        <DialogContent className="max-w-md bg-card border-borderSoft">
          <DialogHeader>
            <DialogTitle>Delete Update?</DialogTitle>
            <DialogDescription>
              This will permanently remove &ldquo;{deletingUpdate?.title}&rdquo; from the Committee Updates feed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletingUpdate(null)}
              className="rounded-xl cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleDelete}
              disabled={isDeleting}
              className="rounded-xl cursor-pointer"
            >
              {isDeleting ? 'Deleting...' : 'Delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ManageCommitteeUpdates;
