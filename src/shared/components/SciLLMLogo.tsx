type SciLLMLogoProps = {
    className?: string;
};

/**
 * Simplified from the supplied SciLLM artwork so it stays legible at 32px:
 * thicker lines, a two-orbit atom, and no star, DNA or wordmark. Coordinates
 * follow the original artwork.
 */
export default function SciLLMLogo({ className }: SciLLMLogoProps) {
    return (
        <svg
            className={className}
            viewBox="212 122 826 826"
            fill="none"
            aria-hidden="true"
        >
            {/* Left half: solid, with circuit traces */}
            <path
                fill="#ff4d00"
                d="M608 283A93 93 0 0 0 421 272A122 122 0 0 0 301 419A135 135 0 0 0 236 622A120 120 0 0 0 350 809A88 88 0 0 0 494 855A66 66 0 0 0 608 815V667A112 112 0 0 1 608 443Z"
            />
            <g stroke="#ffffff" strokeWidth="32" strokeLinejoin="round">
                <path d="M225 482H314L376 418H440" />
                <path d="M205 595H298L338 556H425" />
                <path d="M215 727H300L342 691H530" />
            </g>
            <g fill="#ffffff">
                <circle cx="440" cy="418" r="36" />
                <circle cx="425" cy="556" r="36" />
                <circle cx="520" cy="691" r="36" />
            </g>

            {/* Right half: outlined puzzle piece, with an atom */}
            <path
                stroke="#ff4d00"
                strokeWidth="40"
                strokeLinejoin="round"
                d="M662 285A79 79 0 0 1 808 293A110 110 0 0 1 926 430A122 122 0 0 1 974 622A105 105 0 0 1 888 790A79 79 0 0 1 764 838A62 62 0 0 1 662 800V613H612A58 58 0 0 1 612 497H662Z"
            />
            <g stroke="#ff4d00" strokeWidth="30">
                <ellipse
                    cx="818"
                    cy="595"
                    rx="155"
                    ry="76"
                    transform="rotate(60 818 595)"
                />
                <ellipse
                    cx="818"
                    cy="595"
                    rx="155"
                    ry="76"
                    transform="rotate(120 818 595)"
                />
            </g>
            <circle cx="818" cy="595" r="32" fill="#ff4d00" />
        </svg>
    );
}
