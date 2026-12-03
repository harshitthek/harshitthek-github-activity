const form = document.querySelector('#settings');
const cards = [...document.querySelectorAll('[data-card]')];
const optionGroups = [...form.querySelectorAll('[data-options]')];
const colorToggles = [...form.querySelectorAll('[data-enable]')];
const themeSelect = document.querySelector('#theme');
const timeZoneInput = document.querySelector('#time-zone');
const previewTitle = document.querySelector('#preview-title');
const preview = document.querySelector('#preview-image');
const openSvg = document.querySelector('#open-svg');
const previewStatus = document.querySelector('#preview-status');
const embedFormat = document.querySelector('#embed-format');
const embedCode = document.querySelector('#embed-code');
const copyStatus = document.querySelector('#copy-status');

let activeCard = cards.find(card => card.dataset.card === 'streak');
let previewFailed = false;

function enableColors() {
    for (const toggle of colorToggles) {
        form.elements.namedItem(toggle.dataset.enable).disabled = !toggle.checked;
    }
}

function updateEmbed() {
    const url = openSvg.href;
    const label = activeCard.dataset.label;
    if (embedFormat.value === 'markdown') {
        embedCode.value = `![${label}](${url})`;
    } else if (embedFormat.value === 'url') {
        embedCode.value = url;
    } else {
        const htmlUrl = url.replaceAll('&', '&amp;');
        embedCode.value = `<img src="${htmlUrl}" alt="${label}" />`;
    }
    copyStatus.textContent = '';
}

function isValidTimeZone(timeZone) {
    if (!timeZone || /^[+-]/.test(timeZone)) return false;
    try {
        new Intl.DateTimeFormat('en', {timeZone});
        return true;
    } catch {
        return false;
    }
}

function updatePreview() {
    const url = new URL(activeCard.dataset.api, window.location.origin);
    for (const [key, value] of new FormData(form)) {
        const normalized = value.trim();
        if (key === 'timeZone') {
            url.searchParams.set(key, isValidTimeZone(normalized) ? normalized : timeZoneInput.defaultValue);
            continue;
        }
        if (!normalized) continue;
        const control = form.elements.namedItem(key);
        if (control.type === 'number' && !control.validity.valid) continue;
        url.searchParams.set(key, control.type === 'color' ? normalized.slice(1) : normalized);
    }

    preview.alt = activeCard.dataset.label;
    if (preview.src !== url.href || previewFailed) {
        previewFailed = false;
        previewStatus.textContent = 'Loading preview…';
        preview.src = url.href;
    }
    openSvg.href = url.href;
    updateEmbed();
}

function selectCard(card) {
    activeCard = card;
    for (const option of cards) option.setAttribute('aria-pressed', String(option === card));
    for (const group of optionGroups) {
        group.hidden = group.dataset.options !== card.dataset.card;
        group.disabled = group.hidden;
    }
    previewTitle.textContent = `${card.textContent.trim()} preview`;
    updatePreview();
}

async function loadThemes() {
    try {
        const response = await fetch('/api/theme');
        if (!response.ok) return;
        const {themes} = await response.json();
        const known = new Set([...themeSelect.options].map(option => option.value));
        for (const theme of themes) {
            if (/^[\w-]+$/.test(theme) && !known.has(theme)) {
                const label = theme.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());
                themeSelect.add(new Option(label, theme));
                known.add(theme);
            }
        }
    } catch {
        // The initial theme presets remain available.
    }
}

for (const card of cards) card.addEventListener('click', () => selectCard(card));
for (const toggle of colorToggles) toggle.addEventListener('change', enableColors);
timeZoneInput.addEventListener('input', () => timeZoneInput.setCustomValidity(''));
form.addEventListener('submit', event => {
    event.preventDefault();
    if (activeCard.dataset.card === 'productive-time' && !isValidTimeZone(timeZoneInput.value.trim())) {
        timeZoneInput.setCustomValidity('Use an IANA time zone such as Asia/Kolkata.');
        timeZoneInput.reportValidity();
        return;
    }
    updatePreview();
    if (window.matchMedia('(max-width: 44rem)').matches) {
        document.querySelector('#preview').scrollIntoView({block: 'nearest'});
    }
});

document.querySelector('#reset-settings').addEventListener('click', () => {
    form.reset();
    timeZoneInput.setCustomValidity('');
    enableColors();
    updatePreview();
});
preview.addEventListener('load', () => { previewStatus.textContent = ''; });
preview.addEventListener('error', () => {
    previewFailed = true;
    previewStatus.textContent = 'The preview could not load. Try Update preview.';
});
embedFormat.addEventListener('change', updateEmbed);
document.querySelector('#copy').addEventListener('click', async () => {
    try {
        await navigator.clipboard.writeText(embedCode.value);
        copyStatus.textContent = 'Embed copied.';
    } catch {
        embedCode.focus();
        embedCode.select();
        copyStatus.textContent = 'Embed selected. Press Ctrl+C or Command+C to copy.';
    }
});

selectCard(activeCard);
loadThemes();
