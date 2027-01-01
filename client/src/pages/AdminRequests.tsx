import { cn } from '@/lib/utils';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Calendar, Check, CheckCircle, ChevronDown, ChevronRight, ChevronLeft, Clock, Filter, MapPin, Pencil, RefreshCw, Search, Trash2, X, XCircle, RotateCcw, ExternalLink } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, AlertDescription, AlertTitle } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Skeleton } from '../components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { apiRequest, groupBookings, mapBooking, type ApiBooking, type ApiVenue } from '../lib/api';
import { getErrorMessage } from '../lib/errors';
import { getSocket } from '../lib/socket';
import { toastError, toastSuccess } from '../lib/toast';
import { GroupedBooking, Booking } from '../types';
import EditBookingDialog from '../components/EditBookingDialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../components/ui/popover";

const AdminRequests: React.FC = () => {
  const [requests, setRequests] = useState<GroupedBooking[]>([]);
  const [venues, setVenues] = useState<ApiVenue[]>([]);
  const [searchParams, setSearchParams] = useSearchParams();
  const [filterStatus, setFilterStatusInternal] = useState<string>(
    searchParams.get("status") || "all",
  );

  const setFilterStatus = (status: string) => {
    setFilterStatusInternal(status);
    const newParams = new URLSearchParams(searchParams);
    if (status === "all") {
      newParams.delete("status");
    } else {
      newParams.set("status", status);
    }
    setSearchParams(newParams, { replace: true });
  };

  const [searchTerm, setSearchTerm] = useState("");
  const [filterClub, setFilterClub] = useState<string>("all");
  const [filterVenue, setFilterVenue] = useState<string>("all");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isProcessingAction, setIsProcessingAction] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [bookingIdsToDelete, setBookingIdsToDelete] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const fetchRequests = React.useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [venuesData, bookingsData] = await Promise.all([
        apiRequest<ApiVenue[]>("/api/venues"),
        apiRequest<ApiBooking[]>("/api/admin/bookings", { auth: true }),
      ]);
      setVenues(venuesData);
      setRequests(groupBookings(bookingsData.map(mapBooking)));
    } catch (err) {
      console.error("Failed to fetch requests:", err);
      setError(getErrorMessage(err, "Failed to load requests."));
      setRequests([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  // Socket.io updates
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleBookingNew = () => {
      fetchRequests();
    };

    const handleEventsUpdated = () => {
      fetchRequests();
    };

    socket.on("booking:new", handleBookingNew);
    socket.on("events:updated", handleEventsUpdated);
    socket.on("booking:status_changed", handleEventsUpdated);

    return () => {
      socket.off("booking:new", handleBookingNew);
      socket.off("events:updated", handleEventsUpdated);
      socket.off("booking:status_changed", handleEventsUpdated);
    };
  }, [fetchRequests]);

  const handleAction = async (
    ids: string[],
    action: "approved" | "rejected" | "pending",
  ) => {
    if (isProcessingAction) return;
    setIsProcessingAction(true);
    try {
      await apiRequest("/api/admin/bookings/bulk-status", {
        method: "PATCH",
        auth: true,
        body: { ids, status: action },
      });
      toastSuccess(
        `Request(s) ${action === "approved" ? "approved" : action === "rejected" ? "rejected" : "moved to pending"} successfully`,
      );
      fetchRequests();
    } catch (err) {
      console.error("Failed to update request(s):", err);
      toastError(err, `Failed to ${action} request(s). Please try again.`);
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleSendEmail = async (
    batchId: string | undefined,
    eventId: string | undefined,
  ) => {
    try {
      await apiRequest("/api/admin/bookings/send-email", {
        method: "POST",
        auth: true,
        body: { batchId, eventId },
      });
      toastSuccess("Status email sent to the club successfully!");
    } catch (err) {
      console.error("Failed to send email:", err);
      toastError(err, "Failed to send email.");
    }
  };

  const handleDeleteBooking = (ids: string[]) => {
    setBookingIdsToDelete(ids);
    setDeleteDialogOpen(true);
  };

  const confirmDeleteBooking = async () => {
    if (bookingIdsToDelete.length === 0) return;
    setIsDeleting(true);
    try {
      await Promise.all(
        bookingIdsToDelete.map((id) =>
          apiRequest(`/api/admin/bookings/${id}`, {
            method: "DELETE",
            auth: true,
          }),
        ),
      );
      toastSuccess(
        `Booking${bookingIdsToDelete.length > 1 ? "s" : ""} deleted successfully`,
      );
      fetchRequests();
      setDeleteDialogOpen(false);
    } catch (err) {
      console.error("Failed to delete booking(s):", err);
      toastError(err, "Failed to delete booking(s). Please try again.");
    } finally {
      setIsDeleting(false);
      setBookingIdsToDelete([]);
    }
  };

  const getVenueName = React.useCallback(
    (id: string) => venues.find((v) => v.id === id)?.name || id,
    [venues],
  );

  const uniqueClubs = Array.from(
    new Set(requests.map((req) => req.clubName)),
  ).sort();

  const filteredRequests = requests.filter((req) => {
    const safeBookings = req.bookings || [];
    const isPending =
      req.status === "pending" ||
      (req.status === "partial" &&
        safeBookings.some((b) => b.status === "pending"));
    const matchesSearch =
      String(req.eventName || "")
        .toLowerCase()
        .includes(searchTerm.toLowerCase()) ||
      String(req.bookingName || "")
        .toLowerCase()
        .includes(searchTerm.toLowerCase());
    const matchesClub =
      filterClub === "all" ||
      (req.clubName && req.clubName.toLowerCase() === filterClub.toLowerCase());
    const matchesVenue =
      filterVenue === "all" ||
      safeBookings.some((b) => b.venueId === filterVenue);

    let matchesStatus = true;
    if (filterStatus === "pending") {
      matchesStatus = isPending;
    } else if (filterStatus !== "all") {
      matchesStatus = req.status === filterStatus;
    }

    return matchesSearch && matchesClub && matchesVenue && matchesStatus;
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterClub, filterVenue, filterStatus]);

  const totalPages = Math.ceil(filteredRequests.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedRequests = filteredRequests.slice(
    startIndex,
    startIndex + itemsPerPage,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold text-textPrimary tracking-tight leading-tight">
            Request Management
          </h1>
          <p className="text-textMuted mt-2 text-sm sm:text-base font-medium">
            Review and take action on venue bookings.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-center gap-3 w-full xl:w-auto mt-4 xl:mt-0">
          <Select value={filterClub} onValueChange={setFilterClub}>
            <SelectTrigger id="admin-requests-filter-club" aria-label="Filter by Club" className="w-full sm:flex-1 sm:min-w-[140px] rounded-xl">
              <SelectValue placeholder="All Clubs" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Clubs</SelectItem>
              {uniqueClubs.map((club) => (
                <SelectItem key={club} value={club}>
                  {club}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={filterVenue} onValueChange={setFilterVenue}>
            <SelectTrigger id="admin-requests-filter-venue" aria-label="Filter by Venue" className="w-full sm:flex-1 sm:min-w-[140px] rounded-xl">
              <SelectValue placeholder="All Venues" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Venues</SelectItem>
              {venues.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {v.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={filterStatus} onValueChange={setFilterStatus}>
            <SelectTrigger id="admin-requests-filter-status" aria-label="Filter by Status" className="w-full sm:flex-1 sm:min-w-[140px] rounded-xl">
              <SelectValue placeholder="All Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
              <SelectItem value="partial">Partial</SelectItem>
            </SelectContent>
          </Select>

          <div className="relative w-full sm:flex-1 sm:min-w-[250px] xl:flex-none xl:w-64 shrink-0">
            <Search
              className="absolute left-3 top-2.5 text-textMuted pointer-events-none z-10"
              size={18}
            />
            <Input
              id="admin-requests-search"
              name="searchRequests"
              type="text"
              aria-label="Search requests"
              placeholder="Search requests..."
              className="pl-10 w-full rounded-xl"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
      </div>

      {error && (
        <Alert variant="destructive" className="rounded-xl">
          <AlertTriangle size={16} />
          <AlertTitle>Could not load requests</AlertTitle>
          <AlertDescription className="mt-1">{error}</AlertDescription>
          <Button
            variant="outline"
            size="sm"
            className="mt-3 gap-2"
            onClick={fetchRequests}
          >
            <RefreshCw size={14} />
            Retry
          </Button>
        </Alert>
      )}

      <Card className="rounded-xl overflow-hidden mt-6">
        {isLoading ? (
          <CardContent className="p-6">
            <Skeleton className="h-12 w-full mb-4" />
            <Skeleton className="h-12 w-full mb-4" />
            <Skeleton className="h-12 w-full" />
          </CardContent>
        ) : filteredRequests.length > 0 ? (
          <div className="overflow-x-auto w-full">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead className="bg-hoverSoft border-b border-borderSoft uppercase tracking-wider text-xs font-semibold text-textMuted text-center">
                <tr>
                  <th className="px-3 py-2 sm:py-4 w-[39%] sm:w-[34%] text-center">
                    Booking
                  </th>
                  <th className="px-3 py-2 sm:py-4 w-[34%] text-center">
                    Venue
                  </th>
                  <th className="px-3 py-2 sm:py-4 w-[30%] sm:w-[20%] text-center">
                    Date & Time
                  </th>
                  <th className="px-3 py-2 sm:py-4 w-[5%] text-center">
                    Status
                  </th>
                  <th className="px-3 py-2 sm:py-4 w-[12%] text-center">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {paginatedRequests.map((req, index) => (
                  <AdminRequestRow
                    key={req.ids.join("-")}
                    req={req}
                    index={index}
                    venues={venues}
                    handleAction={handleAction}
                    handleDelete={handleDeleteBooking}
                    handleSendEmail={handleSendEmail}
                    getVenueName={getVenueName}
                    isProcessingAction={isProcessingAction}
                    onEdit={(booking) => {
                      setEditingBooking(booking);
                      setIsEditDialogOpen(true);
                    }}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <CardContent className="p-8 sm:p-12 text-center">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-hoverSoft text-textMuted mb-4">
              <Filter size={24} />
            </div>
            <h2 className="text-lg font-semibold text-textPrimary">
              No requests found
            </h2>
            <p className="text-textMuted mt-1">
              Try adjusting your search or filters.
            </p>
          </CardContent>
        )}
        {filteredRequests.length > 0 && totalPages > 1 && (
          <div className="flex flex-col sm:flex-row items-center justify-between px-4 py-3 sm:px-6 border-t border-borderSoft bg-card gap-4">
            <div className="flex items-center text-sm text-textMuted">
              Showing <span className="font-medium mx-1">{startIndex + 1}</span>{" "}
              to{" "}
              <span className="font-medium mx-1">
                {Math.min(startIndex + itemsPerPage, filteredRequests.length)}
              </span>{" "}
              of{" "}
              <span className="font-medium mx-1">
                {filteredRequests.length}
              </span>{" "}
              results
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                disabled={currentPage === 1}
              >
                <ChevronLeft size={16} className="mr-1" />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setCurrentPage((prev) => Math.min(prev + 1, totalPages))
                }
                disabled={currentPage === totalPages}
              >
                Next
                <ChevronRight size={16} className="ml-1" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      <EditBookingDialog
        open={isEditDialogOpen}
        onOpenChange={setIsEditDialogOpen}
        booking={editingBooking}
        onUpdated={fetchRequests}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="sm:max-w-[400px] rounded-2xl bg-card border border-borderSoft text-textPrimary">
          <DialogHeader>
            <DialogTitle className="text-error flex items-center gap-1.5">
              <Trash2 size={20} />
              Delete Booking Permanently
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to completely delete this booking? This will
              remove the slot from the system and free up the venue. This action
              cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4">
            <Button
              variant="outline"
              onClick={() => setDeleteDialogOpen(false)}
              disabled={isDeleting}
              className="rounded-xl"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDeleteBooking}
              disabled={isDeleting}
              className="rounded-xl bg-error hover:bg-error/90 text-white font-semibold"
            >
              {isDeleting ? "Deleting..." : "Yes, Delete Booking"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

interface AdminRequestRowProps {
  req: GroupedBooking;
  index: number;
  venues: ApiVenue[];
  handleAction: (
    ids: string[],
    action: "approved" | "rejected" | "pending",
  ) => Promise<void>;
  handleDelete: (ids: string[]) => void;
  handleSendEmail: (
    batchId: string | undefined,
    eventId: string | undefined,
  ) => Promise<void>;
  getVenueName: (id: string) => string;
  isProcessingAction: boolean;
  onEdit: (booking: Booking) => void;
}

const AdminRequestRow: React.FC<AdminRequestRowProps> = ({
  req,
  index,
  venues,
  handleAction,
  handleDelete,
  handleSendEmail,
  getVenueName,
  isProcessingAction,
  onEdit,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const safeBookings = req.bookings || [];
  const isMultiVenue = safeBookings.length > 1;

  const isPast =
    req.endTimeISO
      ? new Date(req.endTimeISO).getTime() < Date.now()
      : safeBookings.length > 0 && safeBookings[0].endTimeISO
        ? new Date(safeBookings[0].endTimeISO).getTime() < Date.now()
        : false;

  // Check if issueFlag applies universally to all venues in the batch
  const hasUniversalFlag =
    safeBookings.length > 0 &&
    safeBookings.every(
      (b) => b.issueFlag && b.issueFlag === safeBookings[0].issueFlag,
    );

  const getStatusVariant = (status: string) => {
    switch (status) {
      case "approved":
        return "success";
      case "rejected":
        return "destructive";
      case "partial":
        return "warning";
      default:
        return "pending";
    }
  };

  const safeStatus = req.status || "pending";

  return (
    <>
      <motion.tr
        initial={{ opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.3, delay: index * 0.05 }}
        className={cn(
          "hover:bg-hoverSoft transition-colors",
          isExpanded && "bg-hoverSoft/50",
        )}
        onClick={() => isMultiVenue && setIsExpanded(!isExpanded)}
      >
        <td className="px-3 py-2 sm:py-4">
          <div className="flex items-start">
            {/* Fixed-width slot for the expand arrow to ensure text aligns perfectly across all rows */}
            <div className="w-7 shrink-0 pt-1 -ml-1">
              {isMultiVenue && (
                <div className="text-textMuted">
                  {isExpanded ? (
                    <ChevronDown size={14} />
                  ) : (
                    <ChevronRight size={14} />
                  )}
                </div>
              )}
            </div>
            <div>
              <div className="font-semibold text-textPrimary text-base flex items-center gap-2 flex-wrap">
                <span>{req.bookingName || req.eventName || (req.eventType === 'closed_club' ? 'Internal Meeting' : 'Booking')}</span>
                {req.issueFlag && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-warning/15 text-warning border border-warning/30 hover:bg-warning/25 transition-all cursor-pointer shrink-0 active:scale-95 shadow-sm"
                        title="Click to view flag details"
                      >
                        <AlertTriangle
                          size={11}
                          className="shrink-0 text-warning"
                        />
                        <span>See Flag</span>
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      side="bottom"
                      align="start"
                      onClick={(e) => e.stopPropagation()}
                      className="w-80 sm:w-96 text-xs bg-popover text-popover-foreground border border-borderSoft p-3.5 shadow-2xl rounded-xl z-50"
                    >
                      <div className="font-semibold text-warning flex items-center gap-1.5 mb-2 pb-1.5 border-b border-borderSoft/60">
                        <AlertTriangle
                          size={14}
                          className="shrink-0 text-warning"
                        />
                        <span className="text-sm">
                          Policy Notice & Restrictions
                        </span>
                      </div>
                      <div className="space-y-1.5 text-textSecondary text-xs leading-relaxed">
                        {req.issueFlag.split(" | ").map((part, i) => (
                          <div
                            key={i}
                            className="flex items-start gap-1.5 bg-warning/5 p-2 rounded-lg border border-warning/15"
                          >
                            <span className="text-warning font-bold mt-0.5">
                              •
                            </span>
                            <span className="text-textPrimary">{part}</span>
                          </div>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                )}
              </div>
              {req.eventName && req.bookingName && req.bookingName !== req.eventName && (
                <div className="text-xs text-textMuted mt-0.5 font-medium">
                  Event: {req.eventName}
                </div>
              )}
              <div className="text-xs text-textMuted mt-0.5">
                {req.clubName}
              </div>
              {req.eventStatus === 'pending' && (
                <div className="text-xs font-medium text-warning mt-0.5">
                  Approve the event first
                </div>
              )}
              {req.permissionsLink && (
                <div className="mt-3 mb-1">
                  <a
                    href={
                      req.permissionsLink.match(/^https?:\/\//)
                        ? req.permissionsLink
                        : `https://${req.permissionsLink}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center justify-center gap-1 sm:gap-1.5 p-[1px] px-1.5 rounded-[2rem] border border-brand/30 bg-transparent text-[11px] sm:text-[13px] font-medium text-brand hover:bg-brand/10 transition-colors w-fit"
                  >
                    <ExternalLink className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    View Permissions
                  </a>
                </div>
              )}
            </div>
          </div>
        </td>
        <td className="px-3 py-2 sm:py-4">
          <div className="flex items-center gap-1.5 text-textPrimary">
            {req.venueName}
          </div>
        </td>
        <td className="px-3 py-2 sm:py-4">
          <div className="flex flex-col items-center gap-1">
            <div className="flex items-center gap-1.5">
              <Calendar size={14} className="text-textMuted shrink-0" />
              <div className="flex flex-col text-xs space-y-0.5 items-center text-center">
                <span className="whitespace-nowrap">
                  {req?.date
                    ? new Date(req.date).toLocaleDateString("en-US", {
                        timeZone: "Asia/Kolkata",
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })
                    : ""}{" "}
                  {req?.startTime}
                </span>
                <span className="text-textMuted text-[10px]">to</span>
                <span className="whitespace-nowrap">
                  {req?.date
                    ? new Date(req.endDate || req.date).toLocaleDateString(
                        "en-US",
                        {
                          timeZone: "Asia/Kolkata",
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        },
                      )
                    : ""}{" "}
                  {req?.endTime}
                </span>
              </div>
            </div>
          </div>
        </td>
        <td className="px-3 py-2 sm:py-4">
          <div className="flex">
            <Badge variant={getStatusVariant(safeStatus)}>
              {safeStatus === "partial"
                ? "Partial"
                : String(safeStatus).charAt(0).toUpperCase() +
                  String(safeStatus).slice(1)}
            </Badge>
          </div>
        </td>
        <td className="px-3 items-center py-2 sm:py-4">
          <div className="flex gap-4" onClick={(e) => e.stopPropagation()}>
            <Button
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                handleSendEmail(req.batchId, safeBookings[0]?.event_id);
              }}
              className="text-xs shrink-0 rounded-lg"
              title="Send an email to the club with the current status of all venues in this booking"
              disabled={isProcessingAction}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="mr-1.5"
              >
                <rect width="20" height="16" x="2" y="4" rx="2" />
                <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
              </svg>
              Send Mail
            </Button>
            <div className="flex items-center justify-end gap-1 w-[140px]">
              {!isMultiVenue && safeBookings[0]?.status !== "rejected" && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAction([safeBookings[0].id], "rejected");
                  }}
                  className="text-textMuted hover:text-error h-8 w-8 rounded-full"
                  title={
                    isPast
                      ? "Cannot reject past bookings whose end time has already elapsed"
                      : "Reject this venue"
                  }
                  aria-label="Reject this venue booking"
                  disabled={isProcessingAction || isPast}
                >
                  <XCircle size={18} />
                </Button>
              )}
              {isMultiVenue && req.status !== "rejected" && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAction(req.ids, "rejected");
                  }}
                  className="text-textMuted hover:text-error h-8 w-8 rounded-full"
                  title={
                    isPast
                      ? "Cannot reject past bookings whose end time has already elapsed"
                      : "Reject all venues"
                  }
                  aria-label="Reject all venue bookings in this request"
                  disabled={isProcessingAction || isPast}
                >
                  <XCircle size={18} />
                </Button>
              )}

              {!isMultiVenue && safeBookings[0]?.status !== "approved" && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAction([safeBookings[0].id], "approved");
                  }}
                  className="text-primary hover:text-primary/80 h-8 w-8 rounded-full"
                  title={
                    isPast
                      ? "Cannot approve past bookings whose end time has already elapsed"
                      : "Approve this venue"
                  }
                  aria-label="Approve this venue booking"
                  disabled={isProcessingAction || isPast}
                >
                  <CheckCircle size={18} />
                </Button>
              )}
              {isMultiVenue && req.status !== "approved" && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAction(req.ids, "approved");
                  }}
                  className="text-primary hover:text-primary/80 h-8 w-8 rounded-full"
                  title={
                    isPast
                      ? "Cannot approve past bookings whose end time has already elapsed"
                      : "Approve all venues"
                  }
                  aria-label="Approve all venue bookings in this request"
                  disabled={isProcessingAction || isPast}
                >
                  <CheckCircle size={18} />
                </Button>
              )}

              {!isMultiVenue && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit(safeBookings[0]);
                  }}
                  className="text-textMuted hover:text-primary h-8 w-8 rounded-full"
                  title="Edit booking timings"
                  aria-label="Edit booking timings"
                  disabled={isProcessingAction}
                >
                  <Pencil size={16} />
                </Button>
              )}

              {!isMultiVenue && safeBookings[0]?.status !== "pending" && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAction([safeBookings[0].id], "pending");
                  }}
                  className="text-textMuted hover:text-warning h-8 w-8 rounded-full"
                  title={
                    isPast
                      ? "Cannot change status of past bookings"
                      : "Move to pending"
                  }
                  aria-label="Move booking to pending"
                  disabled={isProcessingAction || isPast}
                >
                  <RotateCcw size={18} />
                </Button>
              )}
              {isMultiVenue && req.status !== "pending" && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAction(req.ids, "pending");
                  }}
                  className="text-textMuted hover:text-warning h-8 w-8 rounded-full"
                  title={
                    isPast
                      ? "Cannot change status of past bookings"
                      : "Move all to pending"
                  }
                  aria-label="Move all bookings in this request to pending"
                  disabled={isProcessingAction || isPast}
                >
                  <RotateCcw size={18} />
                </Button>
              )}

              {!isMultiVenue && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDelete([safeBookings[0].id]);
                  }}
                  className="text-textMuted hover:text-error h-8 w-8 rounded-full"
                  title="Delete this booking permanently"
                  aria-label="Delete this booking permanently"
                  disabled={isProcessingAction}
                >
                  <Trash2 size={16} />
                </Button>
              )}
              {isMultiVenue && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDelete(req.ids);
                  }}
                  className="text-textMuted hover:text-error h-8 w-8 rounded-full"
                  title="Delete all venues in this booking"
                  aria-label="Delete all venues in this booking"
                  disabled={isProcessingAction}
                >
                  <Trash2 size={16} />
                </Button>
              )}
            </div>
          </div>
        </td>
      </motion.tr>

      {/* Expanded view for multi-venue details */}
      <AnimatePresence>
        {isExpanded && (
          <motion.tr
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="bg-primary/5"
          >
            <td colSpan={5} className="px-3 py-2 sm:py-4">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="text-xs font-bold text-textMuted uppercase tracking-wider">
                    Individual Venue Statuses
                  </div>
                </div>
                {safeBookings.map((booking) => {
                  const isBookingPast = booking.endTimeISO
                    ? new Date(booking.endTimeISO).getTime() < Date.now()
                    : isPast;

                  return (
                    <div
                      key={booking.id}
                      className="flex items-center justify-between p-3 bg-background rounded-lg border border-borderSoft shadow-sm gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="font-semibold text-sm text-textPrimary">
                          {getVenueName(booking.venueId)}
                        </span>
                        {booking.issueFlag && !hasUniversalFlag && (
                          <Popover>
                            <PopoverTrigger asChild>
                              <button
                                type="button"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-warning/15 text-warning border border-warning/30 hover:bg-warning/25 transition-all cursor-pointer shrink-0 active:scale-95"
                                title="Click to view flag details"
                              >
                                <AlertTriangle
                                  size={10}
                                  className="shrink-0 text-warning"
                                />
                                <span>Flagged</span>
                              </button>
                            </PopoverTrigger>
                            <PopoverContent
                              side="bottom"
                              align="start"
                              onClick={(e) => e.stopPropagation()}
                              className="w-72 sm:w-80 text-xs bg-popover text-popover-foreground border border-borderSoft p-3 shadow-2xl rounded-xl z-50"
                            >
                              <div className="font-semibold text-warning flex items-center gap-1.5 mb-2 pb-1.5 border-b border-borderSoft/60">
                                <AlertTriangle
                                  size={13}
                                  className="shrink-0 text-warning"
                                />
                                <span>Venue Flag Reason</span>
                              </div>
                              <div className="space-y-1.5 text-textSecondary text-xs leading-relaxed">
                                {booking.issueFlag
                                  .split(" | ")
                                  .map((part: string, i: number) => (
                                    <div
                                      key={i}
                                      className="flex items-start gap-1.5 bg-warning/5 p-1.5 rounded-lg border border-warning/15"
                                    >
                                      <span className="text-warning font-bold">
                                        •
                                      </span>
                                      <span className="text-textPrimary">
                                        {part}
                                      </span>
                                    </div>
                                  ))}
                              </div>
                            </PopoverContent>
                          </Popover>
                        )}
                      </div>

                      <div className="flex items-center gap-4 shrink-0">
                        <Badge
                          variant={
                            booking.status === "approved"
                              ? "success"
                              : booking.status === "rejected"
                                ? "destructive"
                                : "pending"
                          }
                          className="text-[10px] h-5 px-2 font-medium shrink-0"
                        >
                          {booking.status.toUpperCase()}
                        </Badge>

                        <div className="flex items-center justify-end gap-1 w-[140px]">
                          {booking.status !== "rejected" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                handleAction([booking.id], "rejected")
                              }
                              className="h-8 w-8 p-0 text-textMuted hover:text-error"
                              title={
                                isBookingPast
                                  ? "Cannot reject past bookings whose end time has already elapsed"
                                  : "Reject this venue"
                              }
                              aria-label="Reject this venue booking"
                              disabled={isProcessingAction || isBookingPast}
                            >
                              <X size={16} />
                            </Button>
                          )}

                          {booking.status !== "approved" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                handleAction([booking.id], "approved")
                              }
                              className="h-8 w-8 p-0 text-primary hover:text-primary/80"
                              title={
                                isBookingPast
                                  ? "Cannot approve past bookings whose end time has already elapsed"
                                  : "Approve this venue"
                              }
                              aria-label="Approve this venue booking"
                              disabled={isProcessingAction || isBookingPast}
                            >
                              <Check size={16} />
                            </Button>
                          )}

                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onEdit(booking)}
                            className="h-8 w-8 p-0 text-textMuted hover:text-primary"
                            title="Edit booking timings"
                            aria-label="Edit venue booking timings"
                            disabled={isProcessingAction}
                          >
                            <Pencil size={14} />
                          </Button>
                          {booking.status !== "pending" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                handleAction([booking.id], "pending")
                              }
                              className="h-8 w-8 p-0 text-textMuted hover:text-warning"
                              title={
                                isBookingPast
                                  ? "Cannot change status of past bookings"
                                  : "Move to pending"
                              }
                              aria-label="Move venue booking to pending"
                              disabled={isProcessingAction || isBookingPast}
                            >
                              <RotateCcw size={16} />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDelete([booking.id])}
                            className="h-8 w-8 p-0 text-textMuted hover:text-error"
                            title="Delete this venue booking"
                            aria-label="Delete this venue booking"
                            disabled={isProcessingAction}
                          >
                            <Trash2 size={14} />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          </td>
        </motion.tr>
      )}
    </AnimatePresence>
    </>
  );
};

export default AdminRequests;
