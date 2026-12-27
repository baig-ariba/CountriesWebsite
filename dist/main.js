// Imports
import { toggleFunction } from "./toggle.js";
const countryIndex = [];
let cachedCountries = null;
let DEFAULT_VIEWBOX = { x: 0, y: 0, w: 1000, h: 500 };
let viewBox = { ...DEFAULT_VIEWBOX };
let hasDragged = false;
let previewedIso3 = null;
let isTouchInteraction = false;
let zoomAnimationFrame = null;
// Accessing the DOM objects
const tButton = document.querySelector(".lightMode");
const svg = document.getElementById("map");
const mapTooltip = document.getElementById("mapTooltip");
const searchInput = document.getElementById("searchByName");
const infoCard = document.getElementById("infoCard");
const cardContent = document.getElementById("cardContent");
const closeBtn = document.getElementById("closeBtn");
const navLinks = document.querySelectorAll(".nav-links a");
const menuToggle = document.getElementById("menuToggle");
const navLinksList = document.getElementById("navLinks");
const mapWrapper = document.getElementById("mapWrapper");
const countryDetailView = document.getElementById("countryDetailView");
const fullCountryContent = document.getElementById("fullCountryContent");
const backToMapBtn = document.getElementById("backToMapBtn");
// Mode eventListener
tButton?.addEventListener("click", () => {
    toggleFunction();
});
// 1. Build full URLs safely
const GEOJSON_URL = "https://raw." +
    "githubusercontent.com" +
    "/johan/world.geo.json" +
    "/master/countries.geo.json";
const COUNTRIES_JSON_URL = "https://raw." +
    "githubusercontent.com" +
    "/mledoze/countries" +
    "/master/countries.json";
const SVG_NS = "http://www." + "w3.org" + "/2000/svg";
const FLAG_CDN_BASE = "https://" + "flagcdn.com";
// Tooltip Helpers
function showTooltip(text, clientX, clientY) {
    if (!mapTooltip)
        return;
    mapTooltip.textContent = text;
    mapTooltip.classList.add("visible");
    const offset = 14;
    const maxX = window.innerWidth - mapTooltip.offsetWidth - 12;
    const maxY = window.innerHeight - mapTooltip.offsetHeight - 12;
    const left = Math.max(12, Math.min(maxX, clientX + offset));
    const top = Math.max(12, Math.min(maxY, clientY - 36));
    mapTooltip.style.left = `${left}px`;
    mapTooltip.style.top = `${top}px`;
}
function hideTooltip() {
    mapTooltip?.classList.remove("visible");
}
function clearPreview() {
    previewedIso3 = null;
    document
        .querySelectorAll(".country.preview")
        .forEach((el) => el.classList.remove("preview"));
    hideTooltip();
}
// Convert [longitude, latitude] to SVG [x, y] in a 1000x500 viewBox
function project([lon, lat]) {
    const x = (lon + 180) * (1000 / 360);
    const y = (90 - lat) * (500 / 180);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
}
// Build SVG <path> string from GeoJSON Polygon or MultiPolygon
function geometryToPath(geometry) {
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    return polygons
        .map((polygon) => polygon
        .map((ring) => "M" + ring.map(project).join("L") + "Z")
        .join(" "))
        .join(" ");
}
// Helper: Highlight the matching continent link in <nav> & all countries in that continent
function highlightRegion(regionName) {
    const targetRegion = regionName.trim().toLowerCase();
    if (!targetRegion)
        return;
    navLinks.forEach((link) => {
        const linkText = (link.textContent || "").trim().toLowerCase();
        const normalizedLink = linkText === "america" ? "americas" : linkText;
        if (normalizedLink === targetRegion) {
            link.classList.add("active-region");
        }
        else {
            link.classList.remove("active-region");
        }
    });
    countryIndex.forEach((item) => {
        item.path.classList.remove("region-match", "dimmed");
        if (item.region === targetRegion) {
            item.path.classList.add("region-match");
        }
        else {
            item.path.classList.add("dimmed");
        }
    });
}
async function initMap() {
    if (!svg)
        return;
    try {
        const [geoRes, countriesRes] = await Promise.all([
            fetch(GEOJSON_URL),
            fetch(COUNTRIES_JSON_URL),
        ]);
        if (!geoRes.ok || !countriesRes.ok) {
            throw new Error("Failed to load map or country data");
        }
        const geoData = await geoRes.json();
        cachedCountries = (await countriesRes.json());
        const regionByIso = new Map();
        cachedCountries.forEach((c) => {
            if (c.cca3 && c.region) {
                regionByIso.set(c.cca3.toUpperCase(), c.region.toLowerCase());
            }
        });
        geoData.features.forEach((feature) => {
            if (!feature.geometry)
                return;
            const path = document.createElementNS(SVG_NS, "path");
            path.setAttribute("d", geometryToPath(feature.geometry));
            path.setAttribute("class", "country");
            const iso3 = feature.id;
            const name = feature.properties.name;
            const region = regionByIso.get(iso3?.toUpperCase()) || "";
            path.addEventListener("pointerenter", (e) => {
                if (e.pointerType === "touch")
                    return;
                showTooltip(name, e.clientX, e.clientY);
            });
            path.addEventListener("pointermove", (e) => {
                if (e.pointerType === "touch")
                    return;
                showTooltip(name, e.clientX, e.clientY);
            });
            path.addEventListener("pointerleave", (e) => {
                if (e.pointerType === "touch")
                    return;
                hideTooltip();
            });
            path.addEventListener("click", (e) => {
                if (hasDragged)
                    return;
                if (isTouchInteraction && previewedIso3 !== iso3) {
                    clearPreview();
                    previewedIso3 = iso3;
                    path.classList.add("preview");
                    showTooltip(`${name} (tap again for details)`, e.clientX, e.clientY);
                    return;
                }
                clearPreview();
                document
                    .querySelectorAll(".country")
                    .forEach((el) => el.classList.remove("selected", "search-match"));
                path.classList.add("selected");
                fetchCountryDetails(iso3, name);
            });
            svg.appendChild(path);
            countryIndex.push({ iso3, name, region, path });
        });
    }
    catch (err) {
        console.error("Failed to load map borders:", err);
    }
}
// 2. Fetch country details & highlight its continent
async function fetchCountryDetails(iso3, fallbackName) {
    if (!infoCard || !cardContent)
        return;
    infoCard.classList.add("active");
    cardContent.innerHTML = `<p style="color:#94a3b8; padding:2rem 0; text-align:center;">Loading ${fallbackName}...</p>`;
    try {
        if (!cachedCountries) {
            const res = await fetch(COUNTRIES_JSON_URL);
            if (!res.ok)
                throw new Error("Failed to load country database");
            cachedCountries = (await res.json());
        }
        const country = cachedCountries.find((c) => c.cca3.toUpperCase() === iso3?.toUpperCase()) ||
            cachedCountries.find((c) => c.name.common.toLowerCase() === fallbackName.toLowerCase());
        if (!country) {
            throw new Error("Country details not found");
        }
        highlightRegion(country.region);
        renderCountry(country);
    }
    catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        cardContent.innerHTML = `
      <h2>${fallbackName}</h2>
      <p style="color:#f87171; margin-top:0.5rem;">${message}</p>
    `;
    }
}
function renderCountry(c) {
    if (!cardContent)
        return;
    const currencies = c.currencies
        ? Object.values(c.currencies)
            .map((cur) => `${cur.name} (${cur.symbol || ""})`)
            .join(", ")
        : "N/A";
    const languages = c.languages ? Object.values(c.languages).join(", ") : "N/A";
    const flagUrl = `${FLAG_CDN_BASE}/${c.cca2.toLowerCase()}.svg`;
    cardContent.innerHTML = `
    <img class="flag" src="${flagUrl}" alt="Flag of ${c.name.common}" />
    <h2>${c.name.common}</h2>
    <div class="stat"><span>Official Name</span><span>${c.name.official}</span></div>
    <div class="stat"><span>Capital</span><span>${c.capital?.[0] || "N/A"}</span></div>
    <div class="stat"><span>Region</span><span>${c.region} (${c.subregion || "—"})</span></div>
    <div class="stat"><span>Area</span><span>${c.area.toLocaleString()} km²</span></div>
    <div class="stat"><span>Currencies</span><span>${currencies}</span></div>
    <div class="stat"><span>Languages</span><span>${languages}</span></div>
    <button id="moreInfoBtn" type="button" class="more-btn">More →</button>
  `;
    document.getElementById("moreInfoBtn")?.addEventListener("click", () => {
        showFullCountryDetails(c);
    });
}
function showFullCountryDetails(c) {
    if (!mapWrapper || !countryDetailView || !fullCountryContent)
        return;
    clearPreview();
    infoCard?.classList.remove("active");
    mapWrapper.hidden = true;
    countryDetailView.hidden = false;
    countryDetailView.scrollTop = 0;
    const flagUrl = `${FLAG_CDN_BASE}/${c.cca2.toLowerCase()}.svg`;
    const nativeNames = c.name.native
        ? Object.entries(c.name.native)
            .map(([code, val]) => `${val.common} (${val.official}) [${code.toUpperCase()}]`)
            .join("; ")
        : "N/A";
    const currencies = c.currencies
        ? Object.entries(c.currencies)
            .map(([code, cur]) => `${cur.name} (${cur.symbol || "—"}) [${code}]`)
            .join(", ")
        : "N/A";
    const languages = c.languages
        ? Object.entries(c.languages)
            .map(([code, name]) => `${name} (${code})`)
            .join(", ")
        : "N/A";
    const callingCodes = c.idd?.root && c.idd.suffixes?.length
        ? c.idd.suffixes.map((s) => `${c.idd?.root}${s}`).join(", ")
        : c.idd?.root || "N/A";
    const borderButtonsHtml = c.borders?.length
        ? `<div class="border-pills">
        ${c.borders
            .map((iso) => {
            const neighbor = cachedCountries?.find((item) => item.cca3 === iso);
            const label = neighbor ? neighbor.name.common : iso;
            return `<button type="button" class="border-pill" data-iso3="${iso}">${label}</button>`;
        })
            .join("")}
      </div>`
        : `<span>None (Island / No land borders)</span>`;
    const demonym = c.demonyms?.eng
        ? `${c.demonyms.eng.m} (M) / ${c.demonyms.eng.f} (F)`
        : "N/A";
    const translations = c.translations
        ? Object.entries(c.translations)
            .slice(0, 12)
            .map(([lang, val]) => `${lang.toUpperCase()}: ${val.common}`)
            .join(" · ")
        : "N/A";
    fullCountryContent.innerHTML = `
    <div class="detail-hero">
      <img class="detail-flag" src="${flagUrl}" alt="Flag of ${c.name.common}" />
      <div class="detail-title">
        <h2>${c.name.common} ${c.flag || ""}</h2>
        <p>${c.name.official}</p>
      </div>
    </div>

    <div class="detail-grid">
      <div class="detail-card">
        <h3>Names & Codes</h3>
        <div class="detail-row"><span>Native Names</span><span>${nativeNames}</span></div>
        <div class="detail-row"><span>Alt Spellings</span><span>${c.altSpellings?.join(", ") || "N/A"}</span></div>
        <div class="detail-row"><span>ISO Codes</span><span>${c.cca2} / ${c.cca3} / ${c.ccn3 || "—"}</span></div>
        <div class="detail-row"><span>Olympic (CIOC)</span><span>${c.cioc || "N/A"}</span></div>
        <div class="detail-row"><span>Top-Level Domain</span><span>${c.tld?.join(", ") || "N/A"}</span></div>
        <div class="detail-row"><span>Calling Code</span><span>${callingCodes}</span></div>
      </div>

      <div class="detail-card">
        <h3>Geography</h3>
        <div class="detail-row"><span>Region</span><span>${c.region}</span></div>
        <div class="detail-row"><span>Subregion</span><span>${c.subregion || "N/A"}</span></div>
        <div class="detail-row"><span>Capital</span><span>${c.capital?.join(", ") || "N/A"}</span></div>
        <div class="detail-row"><span>Coordinates</span><span>${c.latlng ? `${c.latlng[0]}°, ${c.latlng[1]}°` : "N/A"}</span></div>
        <div class="detail-row"><span>Area</span><span>${c.area.toLocaleString()} km²</span></div>
        <div class="detail-row"><span>Landlocked</span><span>${c.landlocked ? "Yes" : "No"}</span></div>
        <div class="detail-row"><span>Bordering Countries</span>${borderButtonsHtml}</div>
      </div>

      <div class="detail-card">
        <h3>Culture, Economy & Status</h3>
        <div class="detail-row"><span>Currencies</span><span>${currencies}</span></div>
        <div class="detail-row"><span>Languages</span><span>${languages}</span></div>
        <div class="detail-row"><span>Demonym</span><span>${demonym}</span></div>
        <div class="detail-row"><span>Independent</span><span>${c.independent ? "Yes" : "No"}</span></div>
        <div class="detail-row"><span>UN Member</span><span>${c.unMember ? "Yes" : "No"}</span></div>
        <div class="detail-row"><span>Status</span><span>${c.status || "N/A"}</span></div>
      </div>

      <div class="detail-card">
        <h3>Name Translations</h3>
        <div class="detail-row"><span>Selected Languages</span><span>${translations}</span></div>
      </div>
    </div>
  `;
    fullCountryContent
        .querySelectorAll(".border-pill")
        .forEach((btn) => {
        btn.addEventListener("click", () => {
            const targetIso = btn.dataset.iso3;
            if (!targetIso || !cachedCountries)
                return;
            const neighbor = cachedCountries.find((item) => item.cca3.toUpperCase() === targetIso.toUpperCase());
            if (!neighbor)
                return;
            highlightRegion(neighbor.region);
            document
                .querySelectorAll(".country")
                .forEach((el) => el.classList.remove("selected", "search-match"));
            const matchedEntry = countryIndex.find((entry) => entry.iso3?.toUpperCase() === targetIso.toUpperCase());
            if (matchedEntry) {
                matchedEntry.path.classList.add("selected");
                zoomToCountry(matchedEntry.path);
            }
            showFullCountryDetails(neighbor);
        });
    });
}
function closeFullCountryDetails() {
    if (!mapWrapper || !countryDetailView)
        return;
    countryDetailView.hidden = true;
    mapWrapper.hidden = false;
    DEFAULT_VIEWBOX = getInitialViewBox();
    updateViewBox();
}
backToMapBtn?.addEventListener("click", closeFullCountryDetails);
function setMobileMenuOpen(open) {
    if (!menuToggle || !navLinksList)
        return;
    navLinksList.classList.toggle("open", open);
    menuToggle.setAttribute("aria-expanded", String(open));
    menuToggle.textContent = open ? "Continents ▴" : "Continents ▾";
}
function getInitialViewBox() {
    if (!svg)
        return { x: 0, y: 0, w: 1000, h: 500 };
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0)
        return { x: 0, y: 0, w: 1000, h: 500 };
    const containerAspect = rect.width / rect.height;
    const worldAspect = 1000 / 500;
    if (containerAspect > worldAspect) {
        const w = 500 * containerAspect;
        return { x: (1000 - w) / 2, y: 0, w, h: 500 };
    }
    else {
        const h = 1000 / containerAspect;
        return { x: 0, y: (500 - h) / 2, w: 1000, h };
    }
}
function updateViewBox() {
    if (!svg)
        return;
    const rect = svg.getBoundingClientRect();
    const aspect = rect.width && rect.height ? rect.width / rect.height : 2;
    const maxW = Math.max(1000, DEFAULT_VIEWBOX.w);
    viewBox.w = Math.min(maxW, Math.max(80, viewBox.w));
    viewBox.h = viewBox.w / aspect;
    const minX = Math.min(0, DEFAULT_VIEWBOX.x) - 100;
    const maxX = Math.max(1000, DEFAULT_VIEWBOX.x + DEFAULT_VIEWBOX.w) - viewBox.w + 100;
    const minY = Math.min(0, DEFAULT_VIEWBOX.y) - 50;
    const maxY = Math.max(500, DEFAULT_VIEWBOX.y + DEFAULT_VIEWBOX.h) - viewBox.h + 50;
    viewBox.x = Math.max(minX, Math.min(maxX, viewBox.x));
    viewBox.y = Math.max(minY, Math.min(maxY, viewBox.y));
    svg.setAttribute("viewBox", `${viewBox.x.toFixed(2)} ${viewBox.y.toFixed(2)} ${viewBox.w.toFixed(2)} ${viewBox.h.toFixed(2)}`);
}
function animateViewBoxTo(target, duration = 450) {
    if (!svg)
        return;
    if (zoomAnimationFrame !== null) {
        cancelAnimationFrame(zoomAnimationFrame);
    }
    const start = { ...viewBox };
    const startTime = performance.now();
    function step(now) {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / duration);
        const ease = 1 - Math.pow(1 - progress, 3);
        viewBox.x = start.x + (target.x - start.x) * ease;
        viewBox.y = start.y + (target.y - start.y) * ease;
        viewBox.w = start.w + (target.w - start.w) * ease;
        viewBox.h = start.h + (target.h - start.h) * ease;
        updateViewBox();
        if (progress < 1) {
            zoomAnimationFrame = requestAnimationFrame(step);
        }
        else {
            zoomAnimationFrame = null;
        }
    }
    zoomAnimationFrame = requestAnimationFrame(step);
}
function zoomToCountry(path) {
    if (!svg)
        return;
    const bbox = path.getBBox();
    if (!bbox || bbox.width === 0 || bbox.height === 0)
        return;
    const rect = svg.getBoundingClientRect();
    const aspect = rect.width && rect.height ? rect.width / rect.height : 2;
    const paddingFactor = 3.2;
    const minWidth = 110;
    let targetW = Math.max(minWidth, bbox.width * paddingFactor, bbox.height * aspect * paddingFactor);
    targetW = Math.min(DEFAULT_VIEWBOX.w, targetW);
    const targetH = targetW / aspect;
    const centerX = bbox.x + bbox.width / 2;
    const centerY = bbox.y + bbox.height / 2;
    animateViewBoxTo({
        x: centerX - targetW / 2,
        y: centerY - targetH / 2,
        w: targetW,
        h: targetH,
    });
}
function zoomAtCenter(scaleFactor) {
    const newW = viewBox.w * scaleFactor;
    const newH = viewBox.h * scaleFactor;
    viewBox.x += (viewBox.w - newW) / 2;
    viewBox.y += (viewBox.h - newH) / 2;
    viewBox.w = newW;
    viewBox.h = newH;
    updateViewBox();
}
function initZoomAndPan() {
    if (!svg)
        return;
    DEFAULT_VIEWBOX = getInitialViewBox();
    viewBox = { ...DEFAULT_VIEWBOX };
    updateViewBox();
    window.addEventListener("resize", () => {
        if (mapWrapper?.hidden)
            return;
        const prevCenterX = viewBox.x + viewBox.w / 2;
        const prevCenterY = viewBox.y + viewBox.h / 2;
        const zoomRatio = viewBox.w / DEFAULT_VIEWBOX.w;
        DEFAULT_VIEWBOX = getInitialViewBox();
        viewBox.w = DEFAULT_VIEWBOX.w * zoomRatio;
        const rect = svg.getBoundingClientRect();
        const aspect = rect.width && rect.height ? rect.width / rect.height : 2;
        viewBox.h = viewBox.w / aspect;
        viewBox.x = prevCenterX - viewBox.w / 2;
        viewBox.y = prevCenterY - viewBox.h / 2;
        updateViewBox();
    });
    const zoomInBtn = document.getElementById("zoomInBtn");
    const zoomOutBtn = document.getElementById("zoomOutBtn");
    const resetZoomBtn = document.getElementById("resetZoomBtn");
    zoomInBtn?.addEventListener("click", () => zoomAtCenter(0.7));
    zoomOutBtn?.addEventListener("click", () => zoomAtCenter(1.4));
    resetZoomBtn?.addEventListener("click", () => {
        if (zoomAnimationFrame !== null)
            cancelAnimationFrame(zoomAnimationFrame);
        clearPreview();
        DEFAULT_VIEWBOX = getInitialViewBox();
        viewBox = { ...DEFAULT_VIEWBOX };
        updateViewBox();
    });
    svg.addEventListener("pointerdown", (e) => {
        isTouchInteraction = e.pointerType === "touch";
        if (e.target === svg) {
            clearPreview();
        }
    });
    svg.addEventListener("wheel", (e) => {
        e.preventDefault();
        if (zoomAnimationFrame !== null)
            cancelAnimationFrame(zoomAnimationFrame);
        hideTooltip();
        const rect = svg.getBoundingClientRect();
        const scale = e.deltaY < 0 ? 0.85 : 1.18;
        const mouseX = ((e.clientX - rect.left) / rect.width) * viewBox.w + viewBox.x;
        const mouseY = ((e.clientY - rect.top) / rect.height) * viewBox.h + viewBox.y;
        const newW = viewBox.w * scale;
        const newH = viewBox.h * scale;
        viewBox.x = mouseX - ((e.clientX - rect.left) / rect.width) * newW;
        viewBox.y = mouseY - ((e.clientY - rect.top) / rect.height) * newH;
        viewBox.w = newW;
        viewBox.h = newH;
        updateViewBox();
    }, { passive: false });
    let isPanning = false;
    let startX = 0;
    let startY = 0;
    svg.addEventListener("mousedown", (e) => {
        if (zoomAnimationFrame !== null)
            cancelAnimationFrame(zoomAnimationFrame);
        isPanning = true;
        hasDragged = false;
        startX = e.clientX;
        startY = e.clientY;
        svg.classList.add("dragging");
    });
    window.addEventListener("mousemove", (e) => {
        if (!isPanning || !svg)
            return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
            hasDragged = true;
            hideTooltip();
        }
        const rect = svg.getBoundingClientRect();
        viewBox.x -= (dx / rect.width) * viewBox.w;
        viewBox.y -= (dy / rect.height) * viewBox.h;
        startX = e.clientX;
        startY = e.clientY;
        updateViewBox();
    });
    window.addEventListener("mouseup", () => {
        isPanning = false;
        svg?.classList.remove("dragging");
    });
    let lastTouchX = 0;
    let lastTouchY = 0;
    let initialPinchDist = 0;
    const getTouchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
    svg.addEventListener("touchstart", (e) => {
        if (zoomAnimationFrame !== null)
            cancelAnimationFrame(zoomAnimationFrame);
        hasDragged = false;
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        if (e.touches.length === 1 && t0) {
            lastTouchX = t0.clientX;
            lastTouchY = t0.clientY;
        }
        else if (e.touches.length === 2 && t0 && t1) {
            initialPinchDist = getTouchDist(t0, t1);
        }
    }, { passive: false });
    svg.addEventListener("touchmove", (e) => {
        e.preventDefault();
        const rect = svg.getBoundingClientRect();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        if (e.touches.length === 1 && t0) {
            const dx = t0.clientX - lastTouchX;
            const dy = t0.clientY - lastTouchY;
            if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
                hasDragged = true;
                clearPreview();
            }
            viewBox.x -= (dx / rect.width) * viewBox.w;
            viewBox.y -= (dy / rect.height) * viewBox.h;
            lastTouchX = t0.clientX;
            lastTouchY = t0.clientY;
            updateViewBox();
        }
        else if (e.touches.length === 2 && t0 && t1 && initialPinchDist > 0) {
            hasDragged = true;
            clearPreview();
            const currentDist = getTouchDist(t0, t1);
            const scale = initialPinchDist / currentDist;
            zoomAtCenter(scale);
            initialPinchDist = currentDist;
        }
    }, { passive: false });
}
// Reset highlights & close info card when ✕ is clicked
closeBtn?.addEventListener("click", () => {
    clearPreview();
    infoCard?.classList.remove("active");
    navLinks.forEach((l) => l.classList.remove("active-region"));
    document
        .querySelectorAll(".country")
        .forEach((el) => el.classList.remove("selected", "region-match", "dimmed", "search-match"));
});
// 3. Search by country name
searchInput?.addEventListener("input", () => {
    if (countryDetailView && !countryDetailView.hidden) {
        closeFullCountryDetails();
    }
    clearPreview();
    const query = searchInput.value.trim().toLowerCase();
    if (!query) {
        navLinks.forEach((l) => l.classList.remove("active-region"));
        document
            .querySelectorAll(".country")
            .forEach((el) => el.classList.remove("selected", "search-match", "region-match", "dimmed"));
        infoCard?.classList.remove("active");
        animateViewBoxTo({ ...DEFAULT_VIEWBOX });
        return;
    }
    const matches = countryIndex.filter((item) => item.name.toLowerCase().includes(query));
    document
        .querySelectorAll(".country")
        .forEach((el) => el.classList.remove("selected", "search-match"));
    matches.forEach((m) => m.path.classList.add("search-match"));
    const exactMatch = matches.find((m) => m.name.toLowerCase() === query) ||
        (matches.length === 1 ? matches[0] : undefined);
    if (exactMatch) {
        exactMatch.path.classList.add("selected");
        zoomToCountry(exactMatch.path);
        fetchCountryDetails(exactMatch.iso3, exactMatch.name);
    }
});
searchInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
        if (countryDetailView && !countryDetailView.hidden) {
            closeFullCountryDetails();
        }
        const query = searchInput.value.trim().toLowerCase();
        const firstMatch = countryIndex.find((item) => item.name.toLowerCase().includes(query));
        if (firstMatch) {
            clearPreview();
            document
                .querySelectorAll(".country")
                .forEach((el) => el.classList.remove("selected"));
            firstMatch.path.classList.add("selected");
            zoomToCountry(firstMatch.path);
            fetchCountryDetails(firstMatch.iso3, firstMatch.name);
        }
    }
});
menuToggle?.addEventListener("click", () => {
    const isOpen = navLinksList?.classList.contains("open") ?? false;
    setMobileMenuOpen(!isOpen);
});
document.addEventListener("click", (e) => {
    const target = e.target;
    if (!target)
        return;
    if (!menuToggle?.contains(target) && !navLinksList?.contains(target)) {
        setMobileMenuOpen(false);
    }
});
// 4. Filter & highlight countries when clicking a continent link directly
navLinks.forEach((link) => {
    link.addEventListener("click", (e) => {
        e.preventDefault();
        if (countryDetailView && !countryDetailView.hidden) {
            closeFullCountryDetails();
        }
        clearPreview();
        const clickedText = (link.textContent || "").trim().toLowerCase();
        const targetRegion = clickedText === "america" ? "americas" : clickedText;
        const isAlreadyActive = link.classList.contains("active-region");
        navLinks.forEach((l) => l.classList.remove("active-region"));
        document
            .querySelectorAll(".country")
            .forEach((el) => el.classList.remove("selected", "region-match", "dimmed", "search-match"));
        infoCard?.classList.remove("active");
        if (isAlreadyActive) {
            setMobileMenuOpen(false);
            return;
        }
        highlightRegion(targetRegion);
        setMobileMenuOpen(false);
    });
});
initMap();
initZoomAndPan();
//# sourceMappingURL=main.js.map