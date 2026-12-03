import type {VercelRequest, VercelResponse} from '@vercel/node';
import {resolveTheme, sanitizeHexColor} from '../../src/const/theme';
import {fetchStreakStats} from '../../src/github-api/streak';
import {handleCard} from '../../src/server/handle-card';

const dateFormatter = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
});
const formatDate = (date: string) => dateFormatter.format(new Date(date));

const formatRange = (range: {start: string; end: string} | null) => {
    if (!range) return '—';
    const start = formatDate(range.start);
    return range.start === range.end ? start : `${start} – ${formatDate(range.end)}`;
};

export default (req: VercelRequest, res: VercelResponse) =>
    handleCard(req, res, 'streak_card', async (username, theme, override, token) => {
        const stats = await fetchStreakStats(username, token);
        const colors = resolveTheme(theme, override);
        const divider = theme === 'tokyonight' ? '#e4e2e2' : colors.text;
        const border = req.query.hide_border === 'true' ? 'none' : override.border ?? divider;
        const ring = sanitizeHexColor(req.query.ring_color) ?? colors.title;
        const fire = sanitizeHexColor(req.query.fire_color) ?? colors.title;
        const first = stats.firstContribution ? `${formatDate(stats.firstContribution)} – Present` : '—';
        const currentRange = formatRange(stats.currentRange);
        const longestRange = formatRange(stats.longestRange);
        const text = (x: number, y: number, color: string, size: number, value: string | number, weight = 400) =>
            `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}">${value}</text>`;
        const side = (x: number, value: number, label: string, range: string) =>
            text(x, 80, colors.title, 28, value.toLocaleString('en-US'), 700) +
            text(x, 116, colors.title, 14, label) +
            text(x, 146, colors.text, 11, range);

        // Layout and flame path adapted from Jonah Lawrence's MIT-licensed Streak Stats.
        return `<svg xmlns="http://www.w3.org/2000/svg" width="495" height="195" viewBox="0 0 495 195" role="img">
<title>GitHub contribution streak</title>
<desc>${stats.total} total contributions. Current streak ${stats.current} days, ${currentRange}. Longest streak ${stats.longest} days, ${longestRange}.</desc>
<rect x="0.5" y="0.5" width="494" height="194" rx="5" fill="${colors.background}" stroke="${border}"/>
<defs><mask id="streak-flame-cutout">
<rect width="495" height="195" fill="white"/>
<ellipse cx="247.5" cy="32" rx="13" ry="18" fill="black"/>
</mask></defs>
<path d="M165 28V170 M330 28V170" stroke="${divider}" stroke-opacity=".7"/>
<g font-family="Segoe UI, Ubuntu, sans-serif" text-anchor="middle">
${side(82.5, stats.total, 'Total Contributions', first)}
<circle cx="247.5" cy="71" r="40" fill="none" stroke="${ring}" stroke-width="5" mask="url(#streak-flame-cutout)"/>
<path transform="translate(247.5 19.5)" fill="${fire}"
 d="M 1.5 0.67 C 1.5 0.67 2.24 3.32 2.24 5.47 C 2.24 7.53 0.89 9.2 -1.17 9.2 C -3.23 9.2 -4.79 7.53 -4.79 5.47 L -4.76 5.11 C -6.78 7.51 -8 10.62 -8 13.99 C -8 18.41 -4.42 22 0 22 C 4.42 22 8 18.41 8 13.99 C 8 8.6 5.41 3.79 1.5 0.67 Z M -0.29 19 C -2.07 19 -3.51 17.6 -3.51 15.86 C -3.51 14.24 -2.46 13.1 -0.7 12.74 C 1.07 12.38 2.9 11.53 3.92 10.16 C 4.31 11.45 4.51 12.81 4.51 14.2 C 4.51 16.85 2.36 19 -0.29 19 Z"/>
${text(247.5, 80, colors.chart, 28, stats.current, 700)}
${text(247.5, 140, colors.chart, 14, 'Current Streak', 700)}
${text(247.5, 166, colors.text, 11, currentRange)}
${side(412.5, stats.longest, 'Longest Streak', longestRange)}
</g></svg>`;
    });
