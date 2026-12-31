export function isValidPhoneNumber(phone: string): boolean {
    if (!phone) return false;
    
    // Check for illegal characters. Allowed: digits, +, -, spaces, parentheses
    if (!/^[\d\+\-\(\)\s]+$/.test(phone)) return false;

    // Must have between 10 and 15 digits
    const digitsOnly = phone.replace(/\D/g, '');
    return digitsOnly.length >= 10 && digitsOnly.length <= 15;
}

const SAFE_IMAGE_DATA_URI_REGEX = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i;

/** Returns true if the string is a valid http:// or https:// URL. */
export function isValidHttpUrl(url: string): boolean {
    try {
        const parsed = new URL(url.trim());
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

/** Parses a raster base64 image data URI (PNG, JPEG, WebP, GIF); returns null for SVG or malformed URIs. */
export function parseSafeImageDataUri(dataUri: string): { mimeType: string; base64: string } | null {
    const matches = dataUri.trim().match(SAFE_IMAGE_DATA_URI_REGEX);
    if (!matches) return null;
    return {
        mimeType: matches[1].toLowerCase(),
        base64: matches[2],
    };
}

/** Validates that a club logo_url is either an http(s) URL or a safe raster base64 image data URI. */
export function isValidClubLogoUrl(value: string): boolean {
    const trimmed = value.trim();
    if (!trimmed) return false;
    return parseSafeImageDataUri(trimmed) !== null || isValidHttpUrl(trimmed);
}

const SAFE_PDF_DATA_URI_REGEX = /^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/i;

/** Validates an optional committee update attachment URL (http/https, raster image data URI, or PDF data URI). */
export function classifyUpdateAttachment(
    value: string
): { valid: true; type: 'image' | 'file' } | { valid: false } {
    const trimmed = value.trim();
    if (!trimmed) return { valid: false };

    if (parseSafeImageDataUri(trimmed) !== null) {
        return { valid: true, type: 'image' };
    }
    if (SAFE_PDF_DATA_URI_REGEX.test(trimmed)) {
        return { valid: true, type: 'file' };
    }
    if (isValidHttpUrl(trimmed)) {
        const lowerPath = (() => {
            try {
                return new URL(trimmed).pathname.toLowerCase();
            } catch {
                return '';
            }
        })();
        const isImageUrl = /\.(png|jpe?g|webp|gif)$/.test(lowerPath);
        return { valid: true, type: isImageUrl ? 'image' : 'file' };
    }
    return { valid: false };
}
