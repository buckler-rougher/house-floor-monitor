// The footer every static page carries (the Rules, Constitution, Jefferson's Manual, Precedents, About, Legal, Accessibility, and the 404), the same four columns as the two main pages' footers.
// The pages are one file for both sites: on the Senate's host lib/site-footer.js turns it into the Senate's. index.html and senate.html write their own (their buttons open the report box and the Members window in place).
export const SITE_FOOTER = `    <footer class="site-footer">
        <div class="site-footer-grid">
            <div class="site-footer-about">
                <div class="site-footer-brand">MONITORING <span class="brand-nl"><br></span>THE HOUSE <span class="brand-nl"><br></span>FLOOR</div>
                <p class="site-footer-secondary">Not affiliated with the US House of Representatives. For informational purposes only.</p>
                <span class="site-footer-copy">&copy; <span id="footer-year"></span> Evan M. Hollander</span>
            </div>
            <nav class="site-footer-col" aria-label="The site">
                <span class="site-footer-head">The site</span>
                <a class="site-footer-license" href="/about">About</a>
                <a class="site-footer-license" href="/legal">Legal</a>
                <a class="site-footer-license" href="/accessibility">Accessibility</a>
                <a class="site-footer-license" href="/demo">Demo</a>
                <button class="site-footer-license ai-toggle" type="button" data-ai-toggle>Turn off AI summaries</button>
            </nav>
            <nav class="site-footer-col" aria-label="Resources">
                <span class="site-footer-head">Resources</span>
                <a class="site-footer-license" href="/house-rules">Rules of the House</a>
                <a class="site-footer-license" href="/constitution">The Constitution</a>
                <a class="site-footer-license" href="/jefferson">Jefferson&rsquo;s Manual</a>
                <a class="site-footer-license" href="/precedents">Precedents</a>
                <a class="site-footer-license" href="/glossary">Glossary</a>
                <a class="site-footer-license" href="/bills">Bills</a>
                <a class="site-footer-license" href="/#members" data-open-members>Members</a>
                <a class="site-footer-license" href="/#committees" data-open-committees>Committees</a>
            </nav>
            <nav class="site-footer-col" aria-label="The project">
                <span class="site-footer-head">The project</span>
                <a class="site-footer-license ext" href="https://evanhollander.org/contact/?subject=Monitoring%20the%20House%20Floor" target="_blank" rel="noopener">Contact</a>
                <a class="site-footer-license ext" href="https://senate-floor.evanhollander.org" target="_blank" rel="noopener">Senate site (beta)</a>
                <a class="site-footer-license ext" href="https://github.com/buckler-rougher/house-floor-monitor" target="_blank" rel="noopener">Source code</a>
                <a class="site-footer-license ext" href="https://opensource.org/licenses/MIT" target="_blank" rel="noopener license">MIT License</a>
                <a class="site-footer-license ext" href="https://evanhollander.org/contact/?subject=Error%20on%20Monitoring%20the%20House%20Floor" target="_blank" rel="noopener">Report an error</a>
            </nav>
        </div>
    </footer>`;
