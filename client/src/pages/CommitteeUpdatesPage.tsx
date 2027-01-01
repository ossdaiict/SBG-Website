import { motion } from 'framer-motion';
import {
  ArrowLeft,
  CalendarClock,
  ExternalLink,
  FileText,
  Filter,
  Megaphone,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar, AvatarFallback, AvatarImage } from '../components/ui/avatar';
import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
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
import { toastError } from '../lib/toast';
import { cn } from '../lib/utils';
import type { CommitteeOption, CommitteeUpdate } from '../types';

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

const CommitteeUpdatesPage: React.FC = () => {
  const navigate = useNavigate();
  const [updates, setUpdates] = useState<CommitteeUpdate[]>([]);
  const [committees, setCommittees] = useState<CommitteeOption[]>([]);
  const [selectedCommitteeId, setSelectedCommitteeId] = useState<string>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [updatesData, committeesData] = await Promise.all([
        apiRequest<CommitteeUpdate[]>('/api/committee-updates?limit=100'),
        apiRequest<CommitteeOption[]>('/api/committee-updates/committees'),
      ]);
      setUpdates(updatesData || []);
      setCommittees(committeesData || []);
    } catch (err: any) {
      toastError(err?.message || 'Failed to load committee updates');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleUpdatesChanged = () => {
      void loadData();
    };

    socket.on(SOCKET_EVENTS.COMMITTEE_UPDATES_UPDATED, handleUpdatesChanged);
    return () => {
      socket.off(SOCKET_EVENTS.COMMITTEE_UPDATES_UPDATED, handleUpdatesChanged);
    };
  }, [loadData]);

  const filteredUpdates = useMemo(() => {
    if (selectedCommitteeId === 'all') return updates;
    return updates.filter((item) => item.club_id === selectedCommitteeId);
  }, [updates, selectedCommitteeId]);

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  return (
    <div className="w-full max-w-5xl mx-auto px-3.5 sm:px-6 lg:px-8 py-5 sm:py-10 overflow-x-hidden">
      {/* Back Button */}
      <div className="mb-4 sm:mb-5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleBack}
          className="rounded-xl text-textSecondary hover:text-textPrimary hover:bg-hoverSoft -ml-2 h-10 px-3 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 mr-1.5" />
          Back
        </Button>
      </div>

      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="mb-6 sm:mb-8"
      >
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand/10 text-brand text-xs font-semibold mb-3 sm:mb-4 border border-brand/20">
          <Megaphone className="h-3.5 w-3.5" />
          <span>Campus Transparency</span>
        </div>
        <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-textPrimary">
          Committee Updates
        </h1>
        <p className="mt-2 text-sm sm:text-base text-textSecondary max-w-2xl">
          Stay informed about what DAU committees and official bodies are working on, recent progress, meeting takeaways, and important developments across campus.
        </p>
      </motion.div>

      {/* Committee Dropdown Filter */}
      {committees.length > 0 && (
        <div className="mb-6 sm:mb-8 w-full sm:w-72">
          <Select value={selectedCommitteeId} onValueChange={setSelectedCommitteeId}>
            <SelectTrigger className="h-11 rounded-xl bg-card border-borderSoft">
              <div className="flex items-center gap-2 truncate">
                <Filter className="h-4 w-4 text-textMuted shrink-0" />
                <SelectValue placeholder="Filter by committee" />
              </div>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Committees &amp; Bodies</SelectItem>
              {committees.map((committee) => (
                <SelectItem key={committee.id} value={committee.id}>
                  {committee.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Updates Feed */}
      {isLoading ? (
        <div className="space-y-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="rounded-2xl border border-borderSoft bg-card p-6 space-y-4">
              <div className="flex items-center gap-3">
                <Skeleton className="h-10 w-10 rounded-full" />
                <div className="space-y-2 flex-1">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-32" />
                </div>
              </div>
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-20 w-full" />
            </div>
          ))}
        </div>
      ) : filteredUpdates.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-borderSoft bg-card/50 p-12 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand/10 text-brand">
            <Megaphone className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-semibold text-textPrimary">No updates found</h2>
          <p className="mt-1 text-sm text-textMuted max-w-md mx-auto">
            {selectedCommitteeId !== 'all'
              ? 'No updates found for the selected committee.'
              : 'Committees have not published any updates yet. Check back soon!'}
          </p>
          {selectedCommitteeId !== 'all' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-4 rounded-xl cursor-pointer"
              onClick={() => setSelectedCommitteeId('all')}
            >
              Reset filter
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {filteredUpdates.map((item, idx) => {
            const wasEdited =
              item.updated_at &&
              item.created_at &&
              new Date(item.updated_at).getTime() - new Date(item.created_at).getTime() > 60_000;

            return (
              <motion.article
                key={item.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, delay: Math.min(idx * 0.04, 0.2) }}
                className="rounded-2xl border border-borderSoft bg-card/90 backdrop-blur-sm p-4 sm:p-6 shadow-sm hover:shadow-md hover:border-brand/30 transition-all overflow-hidden"
              >
                {/* Committee Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      className={cn(
                        'h-10 w-10 border border-borderSoft shrink-0',
                        item.committee_logo_bg === 'white'
                          ? 'bg-white'
                          : item.committee_logo_bg === 'dark'
                          ? 'bg-slate-900'
                          : 'bg-transparent'
                      )}
                    >
                      <AvatarImage
                        src={item.committee_logo_url || ''}
                        alt={item.committee_name}
                        className="object-contain"
                      />
                      <AvatarFallback className="bg-brand/10 text-brand font-bold text-sm">
                        {item.committee_name.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm sm:text-base text-textPrimary truncate">
                          {item.committee_name}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-textMuted mt-0.5">
                        <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                        <span>{formatISTDateTime(item.created_at)} IST</span>
                        {item.tenure_label && (
                          <span className="text-textMuted/80">· {item.tenure_label}</span>
                        )}
                        {wasEdited && <span className="text-textMuted/70">· Edited</span>}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Title & Content */}
                <h2 className="text-base sm:text-xl font-bold text-textPrimary leading-snug mb-2 break-words">
                  {item.title}
                </h2>
                <div className="text-sm sm:text-[15px] leading-relaxed text-textSecondary whitespace-pre-line break-words">
                  {item.content}
                </div>

                {/* Optional External Image */}
                {item.attachment_url && item.attachment_type === 'image' && (
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => setPreviewImage({ url: item.attachment_url!, title: item.title })}
                      className="block w-full max-w-2xl overflow-hidden rounded-xl border border-borderSoft bg-bgMain/50 hover:opacity-95 transition-opacity cursor-zoom-in text-left"
                    >
                      <img
                        src={item.attachment_url}
                        alt={item.attachment_name || item.title}
                        className="max-h-96 w-full object-cover"
                        loading="lazy"
                      />
                    </button>
                  </div>
                )}

                {/* Optional External Attachment Link */}
                {item.attachment_url && item.attachment_type === 'file' && (
                  <div className="mt-4">
                    <a
                      href={item.attachment_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex w-full sm:w-auto max-w-full items-center gap-2.5 rounded-xl border border-borderSoft bg-hoverSoft/50 hover:bg-hoverSoft px-3.5 sm:px-4 py-2.5 text-sm font-medium text-textPrimary transition-colors"
                    >
                      <FileText className="h-4 w-4 text-brand shrink-0" />
                      <span className="truncate min-w-0 flex-1 sm:max-w-md">
                        {item.attachment_name || 'View Attachment'}
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-textMuted shrink-0" />
                    </a>
                  </div>
                )}
              </motion.article>
            );
          })}
        </div>
      )}

      {/* Image Lightbox */}
      <Dialog open={Boolean(previewImage)} onOpenChange={(open) => !open && setPreviewImage(null)}>
        <DialogContent className="w-[95vw] sm:max-w-4xl p-2 sm:p-4 bg-card border-borderSoft rounded-2xl">
          <DialogHeader className="px-2 pt-1">
            <DialogTitle className="text-base truncate">{previewImage?.title}</DialogTitle>
          </DialogHeader>
          {previewImage && (
            <img
              src={previewImage.url}
              alt={previewImage.title}
              className="max-h-[75vh] w-full object-contain rounded-lg"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default CommitteeUpdatesPage;
