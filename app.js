const state = {
    data: null,
    selectedEngineerId: null,
    activeView: "dashboard",
};

const elements = {
    loading: document.querySelector("#loading-state"),
    error: document.querySelector("#error-state"),
    ranking: document.querySelector("#engineer-ranking"),
    detail: document.querySelector("#engineer-detail"),
    evidenceRows: document.querySelector("#evidence-rows"),
    emptyEvidence: document.querySelector("#empty-evidence"),
    search: document.querySelector("#evidence-search"),
    engineerFilter: document.querySelector("#engineer-filter"),
    productFilter: document.querySelector("#product-filter"),
    kpiFilter: document.querySelector("#kpi-filter"),
    gradeFilter: document.querySelector("#grade-filter"),
    measurementFilter: document.querySelector("#measurement-filter"),
    resultCount: document.querySelector("#result-count"),
};

function textElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    return element;
}

function formatDate(value) {
    if (!value) return "Pending";
    return new Intl.DateTimeFormat("en", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(value));
}

function titleCase(value) {
    return String(value ?? "").replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function getInitiative(initiativeId) {
    return state.data.initiatives.find((initiative) => initiative.id === initiativeId);
}

function getEngineerInitiatives(engineerId) {
    const engineer = state.data.engineers.find((candidate) => candidate.id === engineerId);
    if (!engineer) return [];
    return engineer.person_initiative_scores.map((score) => ({ ...getInitiative(score.initiative_id), personScore: score.score }));
}

function contributorNames(initiative) {
    return initiative.contributions.map((item) => {
        const person = state.data.engineers.find((engineer) => engineer.id === item.person_id);
        return `${person?.name ?? item.person_id} ${Math.round(item.contribution_share * 100)}%`;
    }).join(" · ");
}

function switchView(view) {
    state.activeView = view;
    document.querySelectorAll("[data-view-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.viewPanel !== view;
    });
    document.querySelectorAll("[data-view]").forEach((tab) => {
        const selected = tab.dataset.view === view;
        tab.classList.toggle("is-active", selected);
        tab.setAttribute("aria-current", selected ? "page" : "false");
    });
    window.history.replaceState(null, "", `#${view}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderMetadata() {
    const { snapshot } = state.data;
    const dateRange = `${formatDate(snapshot.window_start)}–${formatDate(snapshot.window_end)}`;
    const sensitivity = snapshot.sensitivity;

    document.querySelector("#dataset-status").textContent = "Frozen · grade D";
    document.querySelector("#coverage-summary").textContent = `${snapshot.commit_total.toLocaleString()} commits accounted for`;
    document.querySelector("#snapshot-summary").textContent = dateRange;
    document.querySelector("#sensitivity-summary").textContent = `${sensitivity.stable_top_five_count}/5 stable · ρ ≥ ${sensitivity.minimum_top_eight_spearman.toFixed(2)}`;
    document.querySelector("#footer-snapshot").textContent = `${dateRange} · ${snapshot.head_sha.slice(0, 12)}`;
    document.querySelector("#rubric-version").textContent = state.data.methodology.rubric_version;
}

function renderRanking() {
    elements.ranking.replaceChildren();
    state.data.engineers.slice(0, 5).forEach((engineer) => {
        const strongest = getInitiative(engineer.person_initiative_scores[0]?.initiative_id);
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "rank-button";
        button.classList.toggle("is-selected", engineer.id === state.selectedEngineerId);
        button.setAttribute("aria-pressed", engineer.id === state.selectedEngineerId ? "true" : "false");
        button.append(textElement("span", "rank-number", String(engineer.rank).padStart(2, "0")));

        const identity = document.createElement("span");
        identity.append(
            textElement("span", "engineer-name", engineer.name),
            textElement("span", "engineer-area", strongest?.product_area ?? "Scored initiative"),
        );
        button.append(identity, textElement("span", "impact-thesis", engineer.impact_thesis));

        const score = document.createElement("span");
        score.className = "score-block";
        score.append(
            textElement("span", "score-number", String(engineer.aggregate_score)),
            textElement("span", "score-label", "aggregate"),
        );
        button.append(score);
        button.addEventListener("click", () => {
            state.selectedEngineerId = engineer.id;
            renderRanking();
            renderEngineerDetail();
        });
        item.append(button);
        elements.ranking.append(item);
    });
}

function makeBadge(value) {
    return textElement("span", "detail-badge", value);
}

function renderEngineerDetail() {
    const engineer = state.data.engineers.find((candidate) => candidate.id === state.selectedEngineerId);
    if (!engineer) return;
    const strongest = getEngineerInitiatives(engineer.id)[0];
    elements.detail.replaceChildren();

    const topLine = document.createElement("div");
    topLine.className = "detail-topline";
    topLine.append(
        textElement("span", "rank-chip", `Rank ${engineer.rank} · ${Math.round(engineer.sensitivity.top_five_rate * 100)}% top-five scenarios`),
        textElement("span", "detail-score", String(engineer.aggregate_score)),
    );
    elements.detail.append(topLine, textElement("h2", "", engineer.name), textElement("p", "detail-thesis", engineer.impact_thesis));

    const kpi = document.createElement("div");
    kpi.className = "kpi-card";
    kpi.append(textElement("span", "", "Primary KPI hypothesis"), textElement("strong", "", engineer.primary_kpi));
    elements.detail.append(kpi);

    if (strongest) {
        const preview = document.createElement("div");
        preview.className = "initiative-preview";
        preview.append(textElement("span", "", "Strongest independent initiative"), textElement("strong", "", strongest.title));
        const badges = document.createElement("div");
        badges.className = "detail-badges";
        badges.append(
            makeBadge(`${strongest.personScore} credited`),
            makeBadge(`Grade ${strongest.evidence_grade}`),
            makeBadge(titleCase(strongest.measurement_state)),
            makeBadge(`${titleCase(strongest.judgment_confidence)} confidence`),
        );
        preview.append(badges, textElement("p", "", strongest.rationale));
        elements.detail.append(preview);
    }

    const actions = document.createElement("div");
    actions.className = "detail-actions";
    const evidenceButton = textElement("button", "", "Open evidence table");
    evidenceButton.type = "button";
    evidenceButton.addEventListener("click", () => {
        elements.engineerFilter.value = engineer.id;
        renderEvidence();
        switchView("data");
    });
    const methodButton = textElement("button", "", "Scoring method");
    methodButton.type = "button";
    methodButton.addEventListener("click", () => switchView("methodology"));
    actions.append(evidenceButton, methodButton);
    elements.detail.append(actions);
}

function addOptions(select, values, formatter = (value) => value) {
    values.forEach((value) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = formatter(value);
        select.append(option);
    });
}

function populateFilters() {
    addOptions(elements.engineerFilter, state.data.engineers.map((item) => item.id), (id) => state.data.engineers.find((item) => item.id === id).name);
    addOptions(elements.productFilter, [...new Set(state.data.initiatives.map((item) => item.product_area))].sort());
    addOptions(elements.kpiFilter, [...new Set(state.data.initiatives.map((item) => item.kpi_hypothesis))].sort());
    addOptions(elements.gradeFilter, [...new Set(state.data.initiatives.map((item) => item.evidence_grade))].sort(), (value) => `Grade ${value}`);
    addOptions(elements.measurementFilter, [...new Set(state.data.initiatives.map((item) => item.measurement_state))].sort(), titleCase);
}

function filteredInitiatives() {
    const query = elements.search.value.trim().toLowerCase();
    const engineerId = elements.engineerFilter.value;
    return state.data.initiatives.filter((initiative) => {
        const people = initiative.contributions.map((item) => state.data.engineers.find((candidate) => candidate.id === item.person_id)?.name ?? item.person_id);
        const searchable = [
            ...people,
            initiative.title,
            initiative.rationale,
            initiative.product_area,
            initiative.kpi_hypothesis,
            initiative.behavioral_predicate,
            ...initiative.uncertainties,
        ].join(" ").toLowerCase();
        return (!query || searchable.includes(query))
            && (!engineerId || initiative.contributions.some((item) => item.person_id === engineerId))
            && (!elements.productFilter.value || initiative.product_area === elements.productFilter.value)
            && (!elements.kpiFilter.value || initiative.kpi_hypothesis === elements.kpiFilter.value)
            && (!elements.gradeFilter.value || initiative.evidence_grade === elements.gradeFilter.value)
            && (!elements.measurementFilter.value || initiative.measurement_state === elements.measurementFilter.value);
    }).sort((a, b) => b.impact_potential - a.impact_potential);
}

function renderEvidenceLinks(initiative) {
    const wrapper = document.createElement("div");
    wrapper.className = "evidence-links";
    initiative.evidence.slice(0, 3).forEach((item) => {
        const link = textElement("a", "table-link", item.pr_number ? `PR #${item.pr_number}` : item.commit_id.slice(0, 7));
        link.href = item.pr_url || item.commit_url;
        link.target = "_blank";
        link.rel = "noreferrer";
        wrapper.append(link);
    });
    if (initiative.evidence.length > 3) wrapper.append(textElement("span", "more-links", `+${initiative.evidence.length - 3} more`));
    return wrapper;
}

function renderEvidence() {
    const initiatives = filteredInitiatives();
    elements.evidenceRows.replaceChildren();
    elements.emptyEvidence.hidden = initiatives.length > 0;
    elements.resultCount.textContent = `${initiatives.length} initiative${initiatives.length === 1 ? "" : "s"}`;

    initiatives.forEach((initiative) => {
        const row = document.createElement("tr");
        const identity = document.createElement("td");
        identity.className = "initiative-cell";
        const details = document.createElement("details");
        details.className = "evidence-details";
        details.append(
            textElement("summary", "", initiative.title),
            textElement("p", "", initiative.rationale),
            textElement("p", "", `Runs when: ${initiative.behavioral_predicate}`),
            textElement("p", "", `Not measured: ${initiative.unresolved_exposure}`),
        );
        identity.append(details, textElement("span", "", contributorNames(initiative)));
        row.append(identity, textElement("td", "", initiative.product_area));

        const kpi = document.createElement("td");
        kpi.append(textElement("strong", "", initiative.kpi_hypothesis), document.createElement("br"), document.createTextNode(initiative.causal_chain.join(" → ")));
        row.append(kpi);

        const dimensions = initiative.dimensions;
        row.append(textElement("td", "", `K${dimensions.directness} · B${dimensions.breadth} · O${dimensions.depth} · L${dimensions.durability}`));
        row.append(textElement("td", "number-cell", String(initiative.impact_potential)));

        const stateCell = document.createElement("td");
        stateCell.append(
            textElement("span", `confidence confidence--${initiative.judgment_confidence}`, initiative.judgment_confidence),
            textElement("span", "state-line", `Grade ${initiative.evidence_grade} · ${titleCase(initiative.measurement_state)}`),
            textElement("span", "state-line", titleCase(initiative.delivery_state)),
        );
        row.append(stateCell, renderEvidenceLinks(initiative));
        elements.evidenceRows.append(row);
    });
}

function downloadCsv() {
    const fields = ["contributors", "initiative", "product", "kpi_hypothesis", "impact_potential", "directness", "breadth", "depth", "durability", "evidence_grade", "measurement_state", "confidence", "pull_requests"];
    const escape = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const rows = filteredInitiatives().map((initiative) => [
        contributorNames(initiative),
        initiative.title,
        initiative.product_area,
        initiative.kpi_hypothesis,
        initiative.impact_potential,
        initiative.dimensions.directness,
        initiative.dimensions.breadth,
        initiative.dimensions.depth,
        initiative.dimensions.durability,
        initiative.evidence_grade,
        initiative.measurement_state,
        initiative.judgment_confidence,
        initiative.evidence.map((item) => item.pr_url || item.commit_url).join(" "),
    ].map(escape).join(","));
    const blob = new Blob([[fields.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "posthog-impact-evidence.csv";
    link.click();
    URL.revokeObjectURL(url);
}

function attachListeners() {
    document.querySelectorAll("[data-view]").forEach((tab) => tab.addEventListener("click", () => switchView(tab.dataset.view)));
    document.querySelectorAll("[data-switch-view]").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.switchView)));
    [elements.search, elements.engineerFilter, elements.productFilter, elements.kpiFilter, elements.gradeFilter, elements.measurementFilter].forEach((control) => {
        control.addEventListener("input", renderEvidence);
        control.addEventListener("change", renderEvidence);
    });
    document.querySelector("#download-csv").addEventListener("click", downloadCsv);
}

async function initialize() {
    try {
        const response = await fetch("data/dashboard.json");
        if (!response.ok) throw new Error(`Data request failed with status ${response.status}`);
        state.data = await response.json();
        state.selectedEngineerId = state.data.engineers[0]?.id ?? null;
        renderMetadata();
        renderRanking();
        renderEngineerDetail();
        populateFilters();
        renderEvidence();
        attachListeners();
        elements.loading.hidden = true;
        const requestedView = window.location.hash.slice(1);
        switchView(["dashboard", "data", "methodology"].includes(requestedView) ? requestedView : "dashboard");
    } catch (error) {
        elements.loading.hidden = true;
        elements.error.hidden = false;
        elements.error.textContent = `The dashboard data could not be loaded. Run this site through a local web server or verify data/dashboard.json. ${error.message}`;
    }
}

initialize();
