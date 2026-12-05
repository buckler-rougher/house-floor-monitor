// The header every static page carries (the Rules, Constitution, Jefferson's Manual, Precedents, Glossary, About, Legal, Accessibility, and the 404): a way back at the left, set in the live site's wordmark type on one line, and the logo small in the middle.
// The pages are one file for both sites: on the Senate's host lib/site-footer.js turns it into the Senate's. index.html and senate.html write their own header.
const header = (name, logo) => `    <header class="rules-page-header">
        <a class="site-header-home" href="/" aria-label="Back to Monitoring the ${name[0]}${name.slice(1).toLowerCase()} Floor"><svg class="site-header-arrow" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/></svg><span class="site-header-wordmark">MONITORING THE ${name} FLOOR</span></a>
        <span class="site-header-logo" aria-hidden="true"><img alt="" draggable="false" src="${logo}"></span>
    </header>`;

export const SITE_HEADER = header('HOUSE', 'house-logo.svg');
// The Senate's own pages (the Standing Rules) are written as the Senate's from the start.
export const SENATE_HEADER = header('SENATE', 'senate-logo.svg');
