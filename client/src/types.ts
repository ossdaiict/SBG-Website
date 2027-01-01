export type Role = 'club' | 'admin';

export type VenueCategory = 'A' | 'B';

export interface Venue {
  id: string;
  name: string;
  category: VenueCategory;
  capacity?: number;
}

export type ClubGroupType = 'A' | 'B' | 'C';

export interface Club {
  name: string;
  group: ClubGroupType;
}

export interface User {
  id?: string;
  email: string;
  name: string; // Display name (e.g., "Programming Club" or "SBG Team Admin")
  role: Role;
  group?: ClubGroupType; // Optional, for clubs
  clubId?: string;
  logoUrl?: string | null;
  logoBg?: 'transparent' | 'white' | 'dark'; // We added this recently
  organization_type?: 'club' | 'committee' | 'organisation' | 'other';
}

export interface ClubMember {
  id: string;
  club_id: string;
  full_name: string;
  roll_number: string | null;
  email: string | null;
  designation: string | null;
  phone: string | null;
  show_number: boolean;
  is_core_member: boolean;
  tenure_start_date: string | null;
  tenure_end_date: string | null;
  tenure_end_reason: string | null;
  promotion_history: string | null;
  created_at: string;
  updated_at: string;
}

export interface AppEvent {
  id: string;
  club_id: string;
  name: string;
  date: string;
  end_date?: string | null;
  venue: string | null;
  dynamic_end_date?: string;
  event_type?: EventType;
  status?: BookingStatus | string;
  created_at: string;
  updated_at: string;
}

export type EventType = 'co_curricular' | 'open_all' | 'closed_club';

export type BookingStatus = 'approved' | 'pending' | 'rejected';

export interface Booking {
  id: string;
  eventName: string;
  bookingName: string;
  venueId: string;
  clubName: string;
  date: string; // ISO Date string
  endDate?: string; // ISO Date string
  startTime: string;
  endTime: string;
  status: BookingStatus;
  eventType?: EventType;
  expectedAttendees?: number;
  batchId?: string;
  clubId?: string;
  isPublic: boolean;
  startTimeISO?: string;
  endTimeISO?: string;
  venueName?: string;
  event_id?: string;
  issueFlag?: string | null;
  permissionsLink?: string | null;
}

export interface GroupedBooking extends Omit<Booking, 'id' | 'venueId' | 'status'> {
  ids: string[];
  venueIds: string[];
  venueName: string; // Comma-separated or compound string
  status: BookingStatus | 'partial'; // Support 'partial' for mixed statuses
  bookings: Booking[]; // The original individual items
  issueFlag?: string | null;
  permissionsLink?: string | null;
}

export interface CommitteeUpdate {
  id: string;
  club_id: string;
  committee_name: string;
  committee_logo_url?: string | null;
  committee_logo_bg?: string | null;
  committee_organization_type?: string | null;
  title: string;
  content: string;
  attachment_url?: string | null;
  attachment_name?: string | null;
  attachment_type?: 'image' | 'file' | null;
  tenure_label?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CommitteeOption {
  id: string;
  name: string;
  logo_url?: string | null;
  logo_bg?: string | null;
  organization_type?: string | null;
}