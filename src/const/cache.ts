const configuredSeconds = Number(process.env.ACTIVITY_CACHE_SECONDS);
export const ACTIVITY_CACHE_SECONDS =
    Number.isInteger(configuredSeconds) && configuredSeconds >= 60 && configuredSeconds <= 3600
        ? configuredSeconds
        : 300;

export const CONST_CACHE_CONTROL = 'public, max-age=60, must-revalidate';
export const ACTIVITY_CDN_CACHE_CONTROL = `public, s-maxage=${ACTIVITY_CACHE_SECONDS}, stale-while-revalidate=60, stale-if-error=3600`;
