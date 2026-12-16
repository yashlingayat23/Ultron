export type MemoryCategory =
  | "identity"
  | "goal"
  | "preference"
  | "person"
  | "task"
  | "meeting"
  | "other";

export type MemorySource = "chat" | "meeting" | "manual";

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  content: string;
  source: MemorySource;
  createdAt: string;
  updatedAt: string;
}

export type CalendarIntentAction = "create" | "list" | "delete" | "update";

export interface CalendarIntent {
  action?: CalendarIntentAction;
  title?: string;
  startIso?: string;
  endIso?: string;
  description?: string;
  location?: string;
  query?: string;
}

export interface CalendarActionResult {
  status:
    | "pending"
    | "created"
    | "listed"
    | "deleted"
    | "updated"
    | "needs_auth"
    | "needs_write_scope"
    | "error";
  event?: CalendarEventItem;
  events?: CalendarEventItem[];
  choices?: {label:string; ticket:string}[];
  intent?: CalendarIntent;
  message?: string;
}

export interface ChatDesktopActionNote {
  label: string;
  ok: boolean;
  message: string;
}

export interface ChatMessage {
  localOnly?: boolean;
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  memoriesSaved?: string[];
  calendarAction?: CalendarActionResult;
  desktopAction?: ChatDesktopActionNote;
  ttsSource?: "elevenlabs" | "browser" | "none";
}

export interface WatchlistStock {
  symbol: string;
  name: string;
  exchange?: string;
}

export interface VoicePrefs {
  voiceVersion?: number;
  localWake?: boolean;
  rate?: number;
  engine?: string;
  speechLang: "en-IN" | "en-US";
  wakeWordEnabled: boolean;
  alwaysListen: boolean;
  autoSpeak: boolean;
}

export interface GoogleAuthStatus {
  signInEnabled?: boolean;
  publicSignIn?: boolean;
  isOwner?: boolean;
  connected: boolean;
  configured: boolean;
  redirectUri?: string;
  email?: string;
  name?: string;
  picture?: string;
  scopes: string[];
  hasCalendarRead: boolean;
  hasCalendarWrite: boolean;
  hasYoutubeRead: boolean;
  hasYoutubeWrite: boolean;
}

export interface CalendarEventItem {
  etag?: string;
  id: string;
  summary: string;
  start: string;
  end: string;
  location?: string;
  htmlLink?: string;
  status?: string;
}

export interface YouTubeChannelStats {
  id: string;
  title: string;
  customUrl?: string;
  thumbnail?: string;
  subscriberCount: string;
  viewCount: string;
  videoCount: string;
}

export interface YouTubeVideoItem {
  id: string;
  title: string;
  publishedAt: string;
  thumbnail?: string;
  viewCount: string;
  likeCount: string;
  commentCount: string;
}

export interface YouTubeCommentItem {
  commentId: string;
  videoId: string;
  videoTitle: string;
  authorDisplayName: string;
  authorProfileImageUrl?: string;
  textDisplay: string;
  likeCount: number;
  publishedAt: string;
}

export interface YouTubeDraftAssistantResult {
  videoIdeas: Array<{
    title: string;
    hook: string;
    whyItWorks: string;
  }>;
  commentReplies: Array<{
    commentId: string;
    author: string;
    originalComment: string;
    draftReply: string;
  }>;
}

export interface MeetingSummaryData {
  title: string;
  summary: string;
  keyDecisions: string[];
  actionItems: string[];
  memoryEntry: string;
}

export interface GroundingCitation {
  title: string;
  uri: string;
}

export interface MorningBriefData {
  generatedAt: string;
  disclaimer: string;
  greeting: string;
  calendarSummary: string;
  youtubeSummary: string;
  marketBrief: string;
  stockHighlights: Array<{
    symbol: string;
    headline: string;
    note: string;
  }>;
  spokenSummary: string;
  citations: GroundingCitation[];
  calendarEvents: CalendarEventItem[];
  youtubeChannel: YouTubeChannelStats | null;
}

export type CoreState = "idle" | "listening" | "thinking" | "speaking" | "meeting";
