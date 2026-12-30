
"use strict";

// =============================================
// BRIEFREADY INTELLIGENCE - UPDATED SCRIPT
// Matches the supplied index.html
// =============================================

const $ = id => document.getElementById(id);

let currentAnalysis = null;
let currentRequest = "";

// =============================================
// SAFE HELPERS
// =============================================

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function arr(value) {
    return Array.isArray(value) ? value : [];
}

function showStatus(message, error = false) {
    const notification = $("notification");

    if (notification) {
        notification.textContent = message;
        notification.classList.add("show");
        notification.classList.toggle("error", error);

        setTimeout(() => {
            notification.classList.remove("show");
        }, 3500);
    }

    console.log(message);
}

function emptyMessage(message) {
    return `<p class="empty-state">${escapeHTML(message)}</p>`;
}

function renderItems(id, items, formatter) {
    const element = $(id);
    if (!element) return;

    items = arr(items);

    element.innerHTML = items.length
        ? items.map(formatter).join("")
        : emptyMessage("No information available.");
}

// =============================================
// NAVIGATION
// =============================================

const titles = {
    overview: "Overview",
    analysis: "New Analysis",
    history: "Analysis History",
    evidence: "Evidence Lock",
    scope: "Scope Radar",
    blueprint: "Project Blueprint",
    results: "Analysis Results"
};

function showPage(pageId) {
    document.querySelectorAll(".page-section").forEach(section => {
        section.classList.remove("active");
    });

    document.querySelectorAll(".nav-link").forEach(link => {
        link.classList.toggle(
            "active",
            link.dataset.page === pageId
        );
    });

    const target = $(pageId);

    if (target) {
        target.classList.add("active");
    }

    const title = $("pageTitle");

    if (title) {
        title.textContent = titles[pageId] || "Workspace";
    }

    if (pageId === "history") {
        renderHistory();
    }

    if (pageId === "evidence") {
        renderEvidencePage();
    }

    if (pageId === "scope") {
        renderScopePage();
    }

    if (pageId === "blueprint") {
        renderBlueprintPage();
    }

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}

window.showPage = showPage;

document.querySelectorAll(".nav-link").forEach(link => {
    link.addEventListener("click", event => {
        event.preventDefault();
        showPage(link.dataset.page);
    });
});

// =============================================
// INPUT
// =============================================

function getRequest(button) {
    if (button?.id === "analyzeBtn") {
        return $("requestInputSecondary")?.value.trim() || "";
    }

    const activePage = document.querySelector(
        ".page-section.active"
    );

    if (activePage?.id === "analysis") {
        return $("requestInputSecondary")?.value.trim() || "";
    }

    return $("requestInput")?.value.trim() || "";
}

// =============================================
// AI ANALYSIS
// =============================================

async function runAnalysis(userRequest, button) {

    button = button || document.activeElement;

    if (typeof userRequest !== "string") {
        userRequest = getRequest(button);
    }

    userRequest = userRequest.trim();

    if (userRequest.length < 20) {
        showStatus(
            "Please enter at least 20 characters of project requirements.",
            true
        );
        return;
    }

    if (userRequest.length > 10000) {
        showStatus("Maximum request length is 10000 characters.", true);
        return;
    }

    const oldHTML = button?.innerHTML;

    if (button) {
        button.disabled = true;
        button.innerHTML =
            '<i class="fa-solid fa-spinner fa-spin"></i> Analyzing...';
    }

    const overlay = $("loadingOverlay");

    if (overlay) {
        overlay.style.display = "flex";
    }

    try {

        const response = await fetch("/analyze", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json"
            },
            body: JSON.stringify({
                request: userRequest
            })
        });

        const responseText = await response.text();

        let data;

        try {
            data = JSON.parse(responseText);
        } catch {
            throw new Error(
                "Invalid server response. Check Flask terminal."
            );
        }

        if (!response.ok) {
            throw new Error(
                data.message ||
                data.error ||
                `Server error: ${response.status}`
            );
        }

        if (!data.analysis) {
            throw new Error(
                data.message || "Analysis was not returned."
            );
        }

        currentAnalysis = data.analysis;
        currentRequest = userRequest;

        // Save analysis
        saveAnalysis(currentAnalysis, currentRequest);

        // Render all results
        renderResults(currentAnalysis);

        // Open results page
        showPage("results");

        showStatus("Analysis generated successfully!");

    } catch (error) {

        console.error("Analysis error:", error);

        showStatus(
            error.message || "Analysis failed.",
            true
        );

    } finally {

        if (button) {
            button.disabled = false;
            button.innerHTML = oldHTML;
        }

        if (overlay) {
            overlay.style.display = "none";
        }
    }
}

window.runAnalysis = runAnalysis;

// =============================================
// RENDER RESULTS
// =============================================

function renderResults(data) {

    if (!data) return;

    const confirmed = arr(data.confirmed_requirements);
    const unclear = arr(data.unclear_requirements);
    const missing = arr(data.missing_requirements);
    const risks = arr(data.scope_risks);
    const deliverables = arr(data.deliverables);
    const questions = arr(data.client_questions);
    const modules = arr(data.project_modules);
    const recommendations = arr(data.recommendations);

    // Project title and summary
    if ($("resultProjectName")) {
        $("resultProjectName").textContent =
            data.project_name || "Project Analysis";
    }

    if ($("executiveSummary")) {
        $("executiveSummary").textContent =
            data.project_brief ||
            data.project_summary ||
            "No project summary available.";
    }

    // Confirmed requirements
    renderItems(
        "confirmedRequirements",
        confirmed,
        item => `
            <div class="result-item">
                <strong>${escapeHTML(
                    item.requirement || item
                )}</strong>

                <p>Evidence: "${escapeHTML(
                    item.evidence || "Not specified"
                )}"</p>

                <span class="status-tag ${
                    item.verified ? "verified-tag" : "unverified-tag"
                }">
                    ${item.verified ? "Verified" : "Unverified"}
                </span>
            </div>
        `
    );

    // Unclear requirements
    renderItems(
        "unclearRequirements",
        unclear,
        item => `
            <div class="result-item">
                <strong>${escapeHTML(item.item || item)}</strong>
                <p>${escapeHTML(item.reason || "")}</p>
                <p>Evidence: ${escapeHTML(item.evidence || "Not specified")}</p>
            </div>
        `
    );

    // Missing requirements
    renderItems(
        "missingRequirements",
        missing,
        item => `
            <div class="result-item">
                <i class="fa-solid fa-circle-exclamation"></i>
                ${escapeHTML(
                    typeof item === "string"
                        ? item
                        : item.item || item.requirement || ""
                )}
            </div>
        `
    );

    // AI recommendations
    renderItems(
        "aiRecommendations",
        recommendations,
        item => `
            <div class="result-item">
                <strong>${escapeHTML(item.recommendation || item)}</strong>
                <p>${escapeHTML(item.reason || "")}</p>
                <span class="status-tag">
                    ${escapeHTML(item.priority || "Medium")} Priority
                </span>
                <span class="status-tag">
                    ${escapeHTML(item.category || "Other")}
                </span>
            </div>
        `
    );

    // Evidence
    renderItems(
        "evidenceSection",
        confirmed,
        item => `
            <div class="result-item">
                <strong>${escapeHTML(item.requirement || item)}</strong>
                <p>Source: "${escapeHTML(item.evidence || "Not specified")}"</p>
                <span class="status-tag ${
                    item.verified ? "verified-tag" : "unverified-tag"
                }">
                    ${item.verified ? "Evidence verified" : "Not verified"}
                </span>
            </div>
        `
    );

    // Scope risks
    renderItems(
        "scopeRisks",
        risks,
        item => `
            <div class="result-item">
                <strong>${escapeHTML(item.risk || item)}</strong>
                <p>${escapeHTML(item.reason || "")}</p>
                <p>Mitigation: ${escapeHTML(item.mitigation || "Not specified")}</p>
                <span class="status-tag">
                    ${escapeHTML(item.severity || "Medium")} Risk
                </span>
            </div>
        `
    );

    // Deliverables
    renderItems(
        "deliverables",
        deliverables,
        item => `
            <div class="result-item">
                <i class="fa-solid fa-check"></i>
                ${escapeHTML(item)}
            </div>
        `
    );

    // Client questions
    renderItems(
        "clientQuestions",
        questions,
        (item, index) => `
            <div class="result-item">
                <strong>Question ${index + 1}</strong>
                <p>${escapeHTML(item)}</p>
            </div>
        `
    );

    // Project modules
    renderItems(
        "projectModulesList",
        modules,
        item => `
            <div class="result-item">
                <strong>${escapeHTML(
                    item.module || item
                )}</strong>
                <p>${escapeHTML(item.purpose || "")}</p>
            </div>
        `
    );

    // Final project brief
    if ($("finalProjectBrief")) {
        $("finalProjectBrief").textContent =
            data.project_brief || "";
    }

    // Refresh other pages
    renderEvidencePage();
    renderScopePage();
    renderBlueprintPage();
}

// =============================================
// LOCAL HISTORY
// =============================================

function getHistory() {
    try {
        const history = JSON.parse(
            localStorage.getItem("briefready_history") || "[]"
        );

        return Array.isArray(history) ? history : [];

    } catch {
        return [];
    }
}

function saveAnalysis(data, userRequest) {

    const history = getHistory();

    history.unshift({
        id: Date.now(),
        date: new Date().toLocaleString(),
        request: userRequest,
        projectName: data.project_name || "Untitled Project",
        analysis: data
    });

    localStorage.setItem(
        "briefready_history",
        JSON.stringify(history.slice(0, 30))
    );

    updateOverview();
}

// =============================================
// HISTORY DISPLAY
// =============================================

function renderHistory() {

    const container = $("historyList");
    if (!container) return;

    const history = getHistory();

    if (!history.length) {
        container.innerHTML =
            emptyMessage("No saved analyses yet.");
        return;
    }

    container.innerHTML = history.map(item => `
        <div class="history-entry">
            <div>
                <strong>${escapeHTML(
                    item.projectName || "Untitled Project"
                )}</strong>
                <p>${escapeHTML(item.date || "")}</p>
            </div>

            <button type="button"
                class="primary-btn"
                data-open-analysis="${escapeHTML(item.id)}">
                Open Analysis
            </button>
        </div>
    `).join("");

    container.querySelectorAll("[data-open-analysis]").forEach(button => {

        button.addEventListener("click", () => {

            const saved = getHistory().find(
                item => String(item.id) === button.dataset.openAnalysis
            );

            if (!saved || !saved.analysis) {
                showStatus("Saved analysis could not be opened.", true);
                return;
            }

            currentAnalysis = saved.analysis;
            currentRequest = saved.request || "";

            if ($("requestInput")) {
                $("requestInput").value = currentRequest;
            }

            if ($("requestInputSecondary")) {
                $("requestInputSecondary").value = currentRequest;
            }

            renderResults(currentAnalysis);

            showPage("results");

            showStatus("Saved analysis opened successfully!");
        });
    });

    renderRecentHistory();
}

// =============================================
// RECENT HISTORY
// =============================================

function renderRecentHistory() {

    const container = $("recentHistory");
    if (!container) return;

    const history = getHistory().slice(0, 3);

    if (!history.length) {
        container.innerHTML =
            emptyMessage("Your recent analyses will appear here.");
        return;
    }

    container.innerHTML = history.map(item => `
        <div class="history-entry">
            <div>
                <strong>${escapeHTML(item.projectName)}</strong>
                <p>${escapeHTML(item.date || "")}</p>
            </div>
            <button type="button"
                class="secondary-btn"
                data-recent-id="${escapeHTML(item.id)}">
                Open
            </button>
        </div>
    `).join("");

    container.querySelectorAll("[data-recent-id]").forEach(button => {
        button.addEventListener("click", () => {
            const saved = getHistory().find(
                item => String(item.id) === button.dataset.recentId
            );

            if (!saved?.analysis) return;

            currentAnalysis = saved.analysis;
            currentRequest = saved.request || "";

            renderResults(currentAnalysis);
            showPage("results");
        });
    });
}

// =============================================
// OVERVIEW STATISTICS
// =============================================

function updateOverview() {

    const history = getHistory();

    const verified = history.reduce((total, entry) => {
        return total + arr(
            entry.analysis?.confirmed_requirements
        ).filter(item => item.verified).length;
    }, 0);

    const questions = history.reduce((total, entry) => {
        return total + arr(
            entry.analysis?.client_questions
        ).length;
    }, 0);

    const modules = history.reduce((total, entry) => {
        return total + arr(
            entry.analysis?.project_modules
        ).length;
    }, 0);

    if ($("totalAnalyses")) {
        $("totalAnalyses").textContent = history.length;
    }

    if ($("verifiedEvidence")) {
        $("verifiedEvidence").textContent = verified;
    }

    if ($("openQuestions")) {
        $("openQuestions").textContent = questions;
    }

    if ($("projectModules")) {
        $("projectModules").textContent = modules;
    }

    renderRecentHistory();
}

// =============================================
// EVIDENCE PAGE
// =============================================

function renderEvidencePage() {

    const container = $("evidencePageContent");
    if (!container) return;

    if (!currentAnalysis) {
        container.innerHTML = emptyMessage("Run an analysis first.");
        return;
    }

    const items = arr(
        currentAnalysis.confirmed_requirements
    );

    container.innerHTML = items.length
        ? items.map(item => `
            <div class="result-item">
                <strong>${escapeHTML(item.requirement || item)}</strong>
                <p>${escapeHTML(item.evidence || "No evidence")}</p>
                <span class="status-tag ${
                    item.verified ? "verified-tag" : "unverified-tag"
                }">
                    ${item.verified ? "Verified" : "Unverified"}
                </span>
            </div>
        `).join("")
        : emptyMessage("No confirmed requirements.");
}

// =============================================
// SCOPE PAGE
// =============================================

function renderScopePage() {

    const container = $("scopePageContent");
    if (!container) return;

    if (!currentAnalysis) {
        container.innerHTML = emptyMessage("Run an analysis first.");
        return;
    }

    const risks = arr(currentAnalysis.scope_risks);
    const unclear = arr(currentAnalysis.unclear_requirements);
    const missing = arr(currentAnalysis.missing_requirements);

    container.innerHTML = `
        <h3>Potential Project Risks</h3>

        ${risks.length ? risks.map(item => `
            <div class="result-item">
                <strong>${escapeHTML(item.risk || item)}</strong>
                <p>${escapeHTML(item.reason || "")}</p>
                <span class="status-tag">
                    ${escapeHTML(item.severity || "Medium")} Risk
                </span>
            </div>
        `).join("") : emptyMessage("No risks identified.")}

        <h3>Unclear Requirements</h3>

        ${unclear.length ? unclear.map(item => `
            <div class="result-item">
                <strong>${escapeHTML(item.item || item)}</strong>
                <p>${escapeHTML(item.reason || "")}</p>
            </div>
        `).join("") : emptyMessage("No unclear requirements.")}

        <h3>Missing Requirements</h3>

        ${missing.length ? missing.map(item => `
            <div class="result-item">
                ${escapeHTML(
                    typeof item === "string" ? item : item.item || item.requirement || ""
                )}
            </div>
        `).join("") : emptyMessage("No missing requirements.")}
    `;
}

// =============================================
// PROJECT BLUEPRINT
// =============================================

function renderBlueprintPage() {

    const container = $("blueprintContent");
    if (!container) return;

    if (!currentAnalysis) {
        container.innerHTML = emptyMessage("Run an analysis first.");
        return;
    }

    const modules = arr(currentAnalysis.project_modules);
    const deliverables = arr(currentAnalysis.deliverables);

    container.innerHTML = `
        <h3>Project Modules</h3>

        ${modules.length ? modules.map(item => `
            <div class="result-item">
                <strong>${escapeHTML(item.module || item)}</strong>
                <p>${escapeHTML(item.purpose || "")}</p>
            </div>
        `).join("") : emptyMessage("No modules identified.")}

        <h3>Project Deliverables</h3>

        ${deliverables.length ? deliverables.map(item => `
            <div class="result-item">${escapeHTML(item)}</div>
        `).join("") : emptyMessage("No deliverables identified.")}
    `;
}

// =============================================
// COPY PROJECT BRIEF
// =============================================

async function copyBrief() {

    const brief = $("finalProjectBrief")?.innerText ||
        currentAnalysis?.project_brief || "";

    if (!brief.trim()) {
        showStatus("No project brief available.", true);
        return;
    }

    try {

        await navigator.clipboard.writeText(brief);

        showStatus("Project brief copied successfully!");

    } catch (error) {

        console.error(error);
        showStatus("Copy failed. Please try again.", true);
    }
}

window.copyBrief = copyBrief;

// =============================================
// PROFESSIONAL PDF DOWNLOAD
// =============================================

function downloadPDF() {

    if (!currentAnalysis) {
        showStatus("Please generate an analysis first.", true);
        return;
    }

    if (!window.jspdf || !window.jspdf.jsPDF) {
        showStatus("PDF library not loaded. Check internet connection.", true);
        return;
    }

    try {

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF("p", "mm", "a4");

        const pageWidth = 210;
        const pageHeight = 297;
        const margin = 18;
        const width = pageWidth - margin * 2;

        let y = 20;

        function checkPage(height = 8) {
            if (y + height > pageHeight - 18) {
                doc.addPage();
                y = 20;
            }
        }

        function heading(title) {

            checkPage(16);
            y += 5;

            doc.setFont("helvetica", "bold");
            doc.setFontSize(13);
            doc.setTextColor(49, 82, 190);
            doc.text(title, margin, y);

            y += 4;

            doc.setDrawColor(220, 225, 235);
            doc.line(margin, y, pageWidth - margin, y);

            y += 7;
        }

        function paragraph(value) {

            if (value === null || value === undefined) return;

            let text = typeof value === "object"
                ? value.requirement ||
                  value.item ||
                  value.risk ||
                  value.recommendation ||
                  JSON.stringify(value)
                : String(value);

            if (!text.trim()) return;

            doc.setFont("helvetica", "normal");
            doc.setFontSize(9.5);
            doc.setTextColor(55, 65, 81);

            const lines = doc.splitTextToSize(text, width);

            lines.forEach(line => {
                checkPage(6);
                doc.text(line, margin, y);
                y += 5;
            });

            y += 2;
        }

        function list(items) {

            items = arr(items);

            if (!items.length) {
                paragraph("No information available.");
                return;
            }

            items.forEach((item, index) => {

                const text = typeof item === "object" && item !== null
                    ? item.requirement ||
                      item.item ||
                      item.risk ||
                      item.recommendation ||
                      item.module ||
                      JSON.stringify(item)
                    : String(item);

                paragraph(`${index + 1}. ${text}`);

                if (item && typeof item === "object") {
                    if (item.evidence) {
                        paragraph("Evidence: " + item.evidence);
                    }

                    if (item.reason) {
                        paragraph("Reason: " + item.reason);
                    }

                    if (item.mitigation) {
                        paragraph("Mitigation: " + item.mitigation);
                    }
                }
            });
        }

        const a = currentAnalysis;

        // Header
        doc.setFillColor(16, 24, 43);
        doc.rect(0, 0, pageWidth, 43, "F");

        doc.setFont("helvetica", "bold");
        doc.setFontSize(23);
        doc.setTextColor(255, 255, 255);
        doc.text("BriefReady", margin, 18);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.text(
            "INTELLIGENCE | PROJECT REQUIREMENTS REPORT",
            margin,
            26
        );

        doc.setTextColor(190, 205, 235);
        doc.text(
            "Generated: " + new Date().toLocaleDateString(),
            margin,
            34
        );

        y = 55;

        heading("01. PROJECT OVERVIEW");
        paragraph("Project Name: " + (a.project_name || "Untitled Project"));
        paragraph(a.project_brief || a.project_summary || "");

        heading("02. CONFIRMED REQUIREMENTS");
        list(a.confirmed_requirements);

        heading("03. UNCLEAR REQUIREMENTS");
        list(a.unclear_requirements);

        heading("04. MISSING REQUIREMENTS");
        list(a.missing_requirements);

        heading("05. AI RECOMMENDATIONS");
        list(a.recommendations);

        heading("06. SCOPE RISKS");
        list(a.scope_risks);

        heading("07. PROJECT DELIVERABLES");
        list(a.deliverables);

        heading("08. CLIENT QUESTIONS");
        list(a.client_questions);

        heading("09. PROJECT MODULES");
        list(a.project_modules);

        // Footer
        const totalPages = doc.internal.getNumberOfPages();

        for (let page = 1; page <= totalPages; page++) {

            doc.setPage(page);

            doc.setDrawColor(225, 230, 240);
            doc.line(18, 282, 192, 282);

            doc.setFont("helvetica", "normal");
            doc.setFontSize(8);
            doc.setTextColor(130, 140, 155);

            doc.text("BriefReady Intelligence", 18, 289);

            doc.text(
                `Page ${page} of ${totalPages}`,
                192,
                289,
                { align: "right" }
            );
        }

        const filename = (
            a.project_name || "BriefReady_Project"
        ).replace(/[^a-z0-9_-]/gi, "_");

        doc.save(filename + "_Report.pdf");

        showStatus("PDF downloaded successfully!");

    } catch (error) {

        console.error("PDF error:", error);

        showStatus(
            "PDF generation failed. Check browser console.",
            true
        );
    }
}

window.downloadPDF = downloadPDF;

// =============================================
// INITIALIZATION
// =============================================

updateOverview();
renderHistory();

console.log("BriefReady Intelligence initialized successfully.");
