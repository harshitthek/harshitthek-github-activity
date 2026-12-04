const configuredSeconds = Number(process.env.ACTIVITY_CACHE_SECONDS);
export const ACTIVITY_CACHE_SECONDS =
    Number.isInteger(configuredSeconds) && configuredSeconds >= 60 && configuredSeconds <= 86400
        ? configuredSeconds
        : 1800;

export const CONST_CACHE_CONTROL = 'public, max-age=60, must-revalidate';
export const ACTIVITY_CDN_CACHE_CONTROL = `public, s-maxage=${ACTIVITY_CACHE_SECONDS}, stale-while-revalidate=86400, stale-if-error=86400`;
