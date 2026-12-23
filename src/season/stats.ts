/** Order of a season stat line (StatLine). Plus-minus came last, so lines from older saves may lack it. */
export const STAT_KEYS = ['gp', 'gs', 'sec', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'pf', 'pm'] as const;
