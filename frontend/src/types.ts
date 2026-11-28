export type Status = 'UP' | 'REDIRECT' | 'DOWN' | 'NOT_CHECKED'
export type ErrorType = 'DNS' | 'TLS' | 'CONNECTION' | 'TIMEOUT' | 'INTERRUPTED'
export interface StoredCheck {
  id: number; checkedAt: string; status: Exclude<Status, 'NOT_CHECKED'>
  httpStatus: number | null; responseTimeMs: number | null; attemptDurationMs: number
  errorType: ErrorType | null; trigger: 'MANUAL' | 'SCHEDULED'
}
export interface Website {
  id: number; name: string; url: string; paused: boolean
  createdAt: string; updatedAt: string; status: Status; stale: boolean; lastCheck: StoredCheck | null
}
export interface Statistics {
  totalChecks: number; successfulChecks: number; redirectChecks: number; failedChecks: number
  networkFailures: number; responseTimeSamples: number; successRatePercent: number | null
  avgResponseTimeMs: number | null; firstCheckAt: string | null; lastCheckAt: string | null
}
export interface TimeWindow { from: string; to: string; bucketSeconds: number }
export interface TimeBucket {
  from: string; to: string; totalChecks: number; successfulChecks: number
  redirectChecks: number; failedChecks: number; networkFailures: number
  responseTimeSamples: number; avgResponseTimeMs: number | null
}
export interface Dashboard {
  generatedAt: string; window: TimeWindow
  websites: { total: number; active: number; paused: number; latestUp: number; latestRedirect: number
    latestDown: number; notChecked: number; activeStale: number }
  checks: Statistics; responseTimeSeries: TimeBucket[]; monitoredWebsites: Website[]
}
export interface History {
  websiteId: number; window: TimeWindow; limit: number; offset: number; total: number
  hasMore: boolean; summary: Statistics; responseTimeSeries: TimeBucket[]; items: StoredCheck[]
}
export type RangeKey = 'day' | 'week' | 'month'
