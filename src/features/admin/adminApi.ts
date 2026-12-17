const chatUrl = import.meta.env.VITE_CHAT_URL;

export interface AdminSession {
  id: string;
  userId: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
  rating: number | null;
  comment: string | null;
  phenotypeCode: string | null;
  messageCount: number;
  preview: string | null;
  disposition: string | null;
  issueCount: number;
  issueCategories: string[];
  llmRating: number | null;
  successLabel: string | null;
  // recorded LLM cost at list price; null when no turn is attributed to the conversation
  usd: number | null;
}

export interface AdminSessionListResponse {
  sessions: AdminSession[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminMessage {
  id: string;
  role: string;
  content: string;
  createdAt: string;
  thumbsUp: boolean | null;
}

export interface AdminSessionDetail {
  id: string;
  userId: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
  rating: number | null;
  comment: string | null;
  phenotypeCode: string | null;
  messages: AdminMessage[];
}

export interface UsageDataPoint {
  date: string;
  unique_users: number;
  conversations: number;
}

export interface UsageAnalyticsResponse {
  period: string;
  // the days just before the period, for the trailing average only
  leadIn: UsageDataPoint[];
  data: UsageDataPoint[];
}

export interface CostDataPoint {
  date: string;
  usd: number;
}

// one Cost-and-usage-tab table row: the user's conversations opened in the period, and every turn
// they were billed for in it, which need not be turns of those conversations
export interface UserUsageRow {
  user: string;
  conversations: number;
  avgMessages: number;
  maxMessages: number;
  usd: number;
  // null when none of the user's conversations in the period has a turn attributed to it
  avgUsd: number | null;
  maxUsd: number | null;
}

export interface CostAnalyticsResponse {
  period: string;
  // as in UsageAnalyticsResponse
  leadIn: CostDataPoint[];
  daily: CostDataPoint[];
  users: UserUsageRow[];
}

// raw per-conversation row from /admin/analytics/quality; aggregated client-side
// into plot series in the Quality plots tab (task .10)
export interface QualityRow {
  sessionId: string;
  createdAt: string;
  llmQualityScore: number | null;
  llmDisposition: string | null;
  successLabel: string | null;
  issueCategories: string[];
}

export interface FeedbackItem {
  user: string;
  comment: string;
  preview: string;
  createdAt: string;
  source: "feedback_dialog" | "session_comment";
  sessionId: string | null;
}

export interface FeedbackListResponse {
  items: FeedbackItem[];
  total: number;
  latestAt: string | null;
  limit: number;
  offset: number;
}

/**
 * Fetches the whole session list in one request: the Conversations tab sorts, filters and
 * paginates client-side, so the server's own filter and paging params go unused.
 */
export async function fetchAdminSessions(
  opts: { limit?: number; offset?: number } = {}
): Promise<AdminSessionListResponse> {
  const params = new URLSearchParams();
  if (opts.limit != null) params.set("limit", String(opts.limit));
  if (opts.offset != null) params.set("offset", String(opts.offset));

  const response = await fetch(`${chatUrl}/v1/admin/sessions?${params}`, {
    credentials: "include",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  return {
    sessions: data.sessions.map(mapSession),
    total: data.total,
    limit: data.limit,
    offset: data.offset,
  };
}

export async function fetchAdminSessionDetail(
  sessionId: string
): Promise<AdminSessionDetail> {
  const response = await fetch(`${chatUrl}/v1/admin/sessions/${sessionId}`, {
    credentials: "include",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  return {
    id: data.id,
    userId: data.user_id,
    title: data.title,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
    rating: data.rating,
    comment: data.comment,
    phenotypeCode: data.phenotype_code,
    messages: data.messages.map((m: any) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      createdAt: m.created_at,
      thumbsUp: m.thumbs_up,
    })),
  };
}

export async function fetchUsageAnalytics(
  period: "week" | "month" | "year" = "week"
): Promise<UsageAnalyticsResponse> {
  const response = await fetch(`${chatUrl}/v1/admin/analytics/usage?period=${period}`, {
    credentials: "include",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = await response.json();
  return { period: body.period, leadIn: body.lead_in ?? [], data: body.data ?? [] };
}

export async function fetchCostAnalytics(
  period: "week" | "month" | "year" = "week"
): Promise<CostAnalyticsResponse> {
  const response = await fetch(`${chatUrl}/v1/admin/analytics/cost?period=${period}`, {
    credentials: "include",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  return {
    period: data.period,
    leadIn: data.lead_in ?? [],
    daily: data.daily ?? [],
    users: (data.users ?? []).map((u: any) => ({
      user: u.user,
      conversations: u.conversations,
      avgMessages: u.avg_messages,
      maxMessages: u.max_messages,
      usd: u.usd,
      avgUsd: u.avg_usd ?? null,
      maxUsd: u.max_usd ?? null,
    })),
  };
}

export async function fetchQualitySeries(): Promise<QualityRow[]> {
  const response = await fetch(`${chatUrl}/v1/admin/analytics/quality`, {
    credentials: "include",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  return (data.rows ?? []).map(mapQualityRow);
}

function mapQualityRow(data: any): QualityRow {
  return {
    sessionId: data.session_id,
    createdAt: data.created_at,
    llmQualityScore: data.llm_quality_score ?? null,
    llmDisposition: data.llm_disposition ?? null,
    successLabel: data.success_label ?? null,
    issueCategories: data.issue_categories ?? [],
  };
}

export async function fetchAdminFeedback(
  params: { limit?: number; offset?: number } = {}
): Promise<FeedbackListResponse> {
  const searchParams = new URLSearchParams();
  if (params.limit != null) searchParams.set("limit", String(params.limit));
  if (params.offset != null) searchParams.set("offset", String(params.offset));

  const response = await fetch(`${chatUrl}/v1/admin/feedback?${searchParams}`, {
    credentials: "include",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  return {
    items: data.items.map(mapFeedbackItem),
    total: data.total,
    latestAt: data.latest_at,
    limit: data.limit,
    offset: data.offset,
  };
}

function mapFeedbackItem(data: any): FeedbackItem {
  return {
    user: data.user,
    comment: data.comment,
    preview: data.preview,
    createdAt: data.created_at,
    source: data.source,
    sessionId: data.session_id,
  };
}

function mapSession(data: any): AdminSession {
  return {
    id: data.id,
    userId: data.user_id,
    title: data.title,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
    rating: data.rating,
    comment: data.comment,
    phenotypeCode: data.phenotype_code,
    messageCount: data.message_count,
    preview: data.preview,
    disposition: data.disposition ?? null,
    issueCount: data.issue_count ?? 0,
    issueCategories: data.issue_categories ?? [],
    llmRating: data.llm_rating ?? null,
    successLabel: data.success_label ?? null,
    usd: data.usd ?? null,
  };
}
