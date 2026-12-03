import {getStreakStats} from '../../src/github-api/streak';

describe('daily contribution streak', () => {
    const days = [
        {date: '2025-12-30', contributionCount: 2},
        {date: '2025-12-31', contributionCount: 1},
        {date: '2026-01-01', contributionCount: 3},
        {date: '2026-01-02', contributionCount: 0}
    ];

    it('keeps yesterday’s run across New Year when today has no commits', () => {
        expect(getStreakStats(days, '2026-01-02')).toEqual({
            total: 6,
            current: 3,
            longest: 3,
            firstContribution: '2025-12-30',
            currentRange: {start: '2025-12-30', end: '2026-01-01'},
            longestRange: {start: '2025-12-30', end: '2026-01-01'}
        });
    });

    it('resets after a missed day and does not count future dates', () => {
        expect(getStreakStats([...days, {date: '2026-01-05', contributionCount: 9}], '2026-01-03')).toEqual({
            total: 6,
            current: 0,
            longest: 3,
            firstContribution: '2025-12-30',
            currentRange: null,
            longestRange: {start: '2025-12-30', end: '2026-01-01'}
        });
    });

    it('reports zero streaks for an empty calendar', () => {
        expect(getStreakStats([], '2026-01-03')).toEqual({
            total: 0,
            current: 0,
            longest: 0,
            firstContribution: '',
            currentRange: null,
            longestRange: null
        });
    });
});
