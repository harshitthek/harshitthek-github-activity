import {fetchPublicContributionDays, getStreakStats, parseContributionCalendarHtml} from '../../src/github-api/streak';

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

describe('public contributions HTML parser', () => {
    const sampleHtml = `
<table>
  <tr>
    <td data-date="2025-12-31" id="c-0" data-level="1" class="ContributionCalendar-day"></td>
    <tool-tip for="c-0">4 contributions on December 31st.</tool-tip>
    <td data-date="2026-12-03" id="c-1" data-level="1" class="ContributionCalendar-day"></td>
    <tool-tip for="c-1">1 contribution on December 3rd.</tool-tip>
    <td data-date="2026-12-04" id="c-2" data-level="0" class="ContributionCalendar-day"></td>
    <tool-tip for="c-2">No contributions on December 4th.</tool-tip>
    <td data-date="2026-12-05" id="c-3" data-level="4" class="ContributionCalendar-day"></td>
    <tool-tip for="c-3">1,024 contributions on December 5th.</tool-tip>
  </tr>
</table>`;

    it('parses daily counts for the requested year including comma-formatted totals', () => {
        expect(parseContributionCalendarHtml(sampleHtml, 2026)).toEqual([
            {date: '2026-12-03', contributionCount: 1},
            {date: '2026-12-04', contributionCount: 0},
            {date: '2026-12-05', contributionCount: 1024}
        ]);
    });

    it('returns null when public calendar fetch fails', async () => {
        const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({ok: false} as Response);
        await expect(fetchPublicContributionDays('harshitthek', 2026, '2026-12-05')).resolves.toBeNull();
        fetchSpy.mockRestore();
    });
});
