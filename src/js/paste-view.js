/*
    Skidleaks Pastes - paste viewer (copy button)

    Copyright (C) 2026 Latte Softworks <latte.to> | MIT License
*/

const copyBtn = document.getElementById("copyBtn");
const pasteContent = document.getElementById("paste-content");

if (copyBtn && pasteContent) {
    copyBtn.addEventListener("click", function() {
        navigator.clipboard.writeText(pasteContent.textContent).then(function() {
            copyBtn.textContent = "Copied!";
            setTimeout(function() { copyBtn.textContent = "Copy"; }, 1500);
        }).catch(function() {
            copyBtn.textContent = "Copy failed";
        });
    });
}
