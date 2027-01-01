import { Clock, FileText, ShieldAlert, Users } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../components/ui/accordion';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { apiRequest, type ApiClub, type ApiVenue } from '../lib/api';

function formatHHMM12h(hhmm: string): string {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((hhmm || '').trim());
  if (!match) return hhmm;
  const h24 = Number(match[1]);
  const m = match[2];
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${m} ${period}`;
}

const PolicyPage: React.FC = () => {
  const [clubs, setClubs] = useState<ApiClub[]>([]);
  const [venues, setVenues] = useState<ApiVenue[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const loadPolicyData = async () => {
      try {
        const [clubsData, venuesData, settingsData] = await Promise.all([
          apiRequest<ApiClub[]>('/api/clubs').catch(() => []),
          apiRequest<ApiVenue[]>('/api/venues').catch(() => []),
          apiRequest<Record<string, string>>('/api/settings', { cache: 'no-store' }).catch(() => ({} as Record<string, string>)),
        ]);
        if (!active) return;
        setClubs(clubsData);
        setVenues(venuesData);
        setSettings(settingsData);
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadPolicyData();
    return () => {
      active = false;
    };
  }, []);

  const getClubsByGroup = (group: 'A' | 'B' | 'C') =>
    clubs
      .filter((c) => (c.group_category || '').toUpperCase() === group)
      .sort((a, b) => a.name.localeCompare(b.name));

  const autoApprovalVenues = venues
    .filter((v) => v.is_active !== false && v.category === 'auto_approval')
    .map((v) => v.name);
  const restrictedVenues = venues
    .filter((v) => v.is_active !== false && v.category === 'needs_approval')
    .map((v) => v.name);

  const coCurricularDays = settings.policy_co_curricular_advance_days ?? '14';
  const openAllDays = settings.policy_open_all_advance_days ?? '20';
  const closedClubDays = settings.policy_closed_club_advance_days ?? '1';
  const meetDays = settings.policy_meet_advance_days ?? '0';
  const restrictedStartRaw = settings.policy_restricted_start_time ?? '08:00';
  const restrictedEndRaw = settings.policy_restricted_end_time ?? '19:00';
  const weekendStartRaw = settings.policy_weekend_start_time ?? '00:00';
  const weekendEndRaw = settings.policy_weekend_end_time ?? '20:00';
  const restrictedStart = formatHHMM12h(restrictedStartRaw);
  const restrictedEnd = formatHHMM12h(restrictedEndRaw);
  const weekendStart = formatHHMM12h(weekendStartRaw);
  const weekendEnd = formatHHMM12h(weekendEndRaw);
  const coCurricularLimit = settings.policy_co_curricular_limit ?? '4';
  const reportDeadlineDays = settings.policy_report_deadline_days ?? '7';

  const renderAdvanceNotice = (days: string) =>
    Number(days) > 0 ? (
      <>Must be booked at least <span className="text-error font-bold">{days} days</span> in advance.</>
    ) : (
      <>No advance notice day requirement.</>
    );

  return (
    <div className="max-w-4xl 3xl:max-w-6xl 4k:max-w-7xl mx-auto space-y-6 sm:space-y-8 w-full px-1 3xl:px-4">
      <div className="text-center pb-6 sm:pb-8 border-b border-borderSoft">
        <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-foreground tracking-tighter">Slot Booking Policy</h1>
        <p className="text-muted-foreground mt-2 text-sm sm:text-base font-medium max-w-lg mx-auto">Guidelines for venue reservation and campus event conduct</p>
      </div>

      <Accordion type="single" collapsible defaultValue="item-0" className="space-y-3 sm:space-y-4">
        <div>
          <AccordionItem value="item-0" className="border border-borderSoft rounded-lg bg-card shadow-sm overflow-hidden">
            <AccordionTrigger className="px-5 py-4 hover:no-underline cursor-pointer hover:bg-hoverSoft/30 transition-colors">
              <div className="flex items-center gap-3">
                <Clock className="text-primary" size={20} />
                <span className="font-semibold text-foreground">Timeline &amp; Booking Windows</span>
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-5 pb-5 pt-0">
              {loading ? (
                <p className="text-xs text-muted-foreground py-2">Loading booking policy...</p>
              ) : (
                <ul className="list-disc pl-6 space-y-2 text-sm text-muted-foreground">
                  <li><strong>Co-curricular Events:</strong> {renderAdvanceNotice(coCurricularDays)} (Max <strong className="text-foreground">{coCurricularLimit}</strong> per semester.)</li>
                  <li><strong>Open-for-All Events:</strong> {renderAdvanceNotice(openAllDays)}</li>
                  <li><strong>Closed Club Events:</strong> {renderAdvanceNotice(closedClubDays)}</li>
                  <li><strong>Internal Meetings:</strong> {renderAdvanceNotice(meetDays)}</li>
                  <li>
                    <strong>Academic Hours (Mon–Fri):</strong>{' '}
                    {restrictedStartRaw < restrictedEndRaw ? (
                      <>Bookings between <strong className="text-foreground">{restrictedStart} – {restrictedEnd} IST</strong> are flagged as restricted weekday hours.</>
                    ) : (
                      <>No restricted weekday hours.</>
                    )}
                  </li>
                  <li>
                    <strong>Weekend Hours (Sat–Sun):</strong>{' '}
                    {weekendStartRaw < weekendEndRaw ? (
                      <>Bookings between <strong className="text-foreground">{weekendStart} – {weekendEnd} IST</strong> are flagged as restricted weekend hours.</>
                    ) : (
                      <>No restricted weekend hours.</>
                    )}
                  </li>
                </ul>
              )}
            </AccordionContent>
          </AccordionItem>
        </div>

        <div>
          <AccordionItem value="item-1" className="border border-borderSoft rounded-lg bg-card shadow-sm overflow-hidden">
            <AccordionTrigger className="px-5 py-4 hover:no-underline cursor-pointer hover:bg-hoverSoft/30 transition-colors">
              <div className="flex items-center gap-3">
                <ShieldAlert className="text-primary" size={20} />
                <span className="font-semibold text-foreground">Parallel Booking Policy</span>
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-5 pb-5 pt-0">
              <p className="mb-3 text-sm text-muted-foreground">To ensure maximum student participation and avoid conflict of interests, the following parallel booking rules apply:</p>
              <ul className="list-disc pl-6 space-y-2 text-sm text-muted-foreground">
                <li>Two clubs from the <strong className="text-foreground">same group</strong> (e.g., Group A and Group A) cannot hold major events simultaneously.</li>
                <li>Parallel events are <strong className="text-foreground">permitted</strong> if the clubs belong to <strong className="text-foreground">different groups</strong> (e.g., Group A and Group C).</li>
                <li>Exceptions are made for Closed Club events (internal meetings) which do not require mass student participation.</li>
              </ul>
            </AccordionContent>
          </AccordionItem>
        </div>

        <div>
          <AccordionItem value="item-2" className="border border-borderSoft rounded-lg bg-card shadow-sm overflow-hidden">
            <AccordionTrigger className="px-5 py-4 hover:no-underline cursor-pointer hover:bg-hoverSoft/30 transition-colors">
              <div className="flex items-center gap-3">
                <FileText className="text-primary" size={20} />
                <span className="font-semibold text-foreground">Venue Categories &amp; Approval</span>
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-5 pb-5 pt-0">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2">
                <Card className="border border-border">
                  <CardHeader>
                    <CardTitle as="h3" className="text-base">Category A (Auto-Approval)</CardTitle>
                    <CardDescription className="text-xs">
                      {loading ? 'Loading venues...' : autoApprovalVenues.length > 0 ? autoApprovalVenues.join(', ') : 'No active Category A venues'}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm text-muted-foreground">Bookings are automatically confirmed if the slot is vacant and timeline rules are met. No manual intervention required.</p>
                  </CardContent>
                </Card>
                <Card className="border border-border">
                  <CardHeader>
                    <CardTitle as="h3" className="text-base">Category B (Restricted)</CardTitle>
                    <CardDescription className="text-xs">
                      {loading ? 'Loading venues...' : restrictedVenues.length > 0 ? restrictedVenues.join(', ') : 'No active Category B venues'}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm text-muted-foreground">Always requires manual approval from the SBG Deputy Convener. Pending status applies until approved.</p>
                  </CardContent>
                </Card>
              </div>
            </AccordionContent>
          </AccordionItem>
        </div>

        <div>
          <AccordionItem value="item-3" className="border border-borderSoft rounded-lg bg-card shadow-sm overflow-hidden">
            <AccordionTrigger className="px-5 py-4 hover:no-underline cursor-pointer hover:bg-hoverSoft/30 transition-colors">
              <div className="flex items-center gap-3">
                <Users className="text-primary" size={20} />
                <span className="font-semibold text-foreground">Club &amp; Committee Groups Appendix</span>
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-5 pb-5 pt-0">
              {loading ? (
                <p className="text-xs text-muted-foreground py-2">Loading clubs and committees...</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6 mt-2">
                  <div>
                    <h3 className="font-bold text-brand mb-2 border-b border-brand/30 pb-1">Group A (Tech)</h3>
                    <ul className="space-y-1 text-xs text-muted-foreground">
                      {getClubsByGroup('A').map((c) => <li key={c.id}>{c.name}</li>)}
                    </ul>
                  </div>
                  <div>
                    <h3 className="font-bold text-brand mb-2 border-b border-brand/30 pb-1">Group B (Cultural)</h3>
                    <ul className="space-y-1 text-xs text-muted-foreground">
                      {getClubsByGroup('B').map((c) => <li key={c.id}>{c.name}</li>)}
                    </ul>
                  </div>
                  <div>
                    <h3 className="font-bold text-brand mb-2 border-b border-brand/30 pb-1">Group C (Sports)</h3>
                    <ul className="space-y-1 text-xs text-muted-foreground">
                      {getClubsByGroup('C').map((c) => <li key={c.id}>{c.name}</li>)}
                    </ul>
                  </div>
                </div>
              )}
            </AccordionContent>
          </AccordionItem>
        </div>
      </Accordion>
    </div>
  );
};

export default PolicyPage;
