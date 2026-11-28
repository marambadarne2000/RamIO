// 'stale' is computed from the current clock, not a persisted mutation.
export const stableSites = sites => sites.map(({ stale: _stale, ...site }) => site)
