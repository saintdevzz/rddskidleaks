/*
    Skidleaks Pastes - new paste form

    Copyright (C) 2026 Latte Softworks <latte.to> | MIT License
*/

const pasteForm = document.getElementById("pasteForm");
const pasteStatus = document.getElementById("pasteStatus");
const createBtn = document.getElementById("createBtn");

pasteForm.addEventListener("submit", async function(event) {
    event.preventDefault();

    const content = document.getElementById("pasteContent").value;
    if (content.length === 0) {
        pasteStatus.textContent = "Paste content is required";
        return;
    }

    createBtn.disabled = true;
    pasteStatus.textContent = "Creating paste..";

    try {
        const resp = await fetch("/api/pastes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                content: content,
                title: document.getElementById("pasteTitle").value,
                expiry: document.getElementById("pasteExpiry").value,
            }),
        });

        const data = await resp.json().catch(() => ({}));

        if (! resp.ok) {
            pasteStatus.textContent = data.error || `Failed to create paste (HTTP ${resp.status})`;
            createBtn.disabled = false;
            return;
        }

        window.location.href = data.url;
    } catch (err) {
        pasteStatus.textContent = `Failed to create paste (${err && err.message ? err.message : err})`;
        createBtn.disabled = false;
    }
});
