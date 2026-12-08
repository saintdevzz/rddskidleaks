/*
    Skidleaks custom dropdowns

    Progressive enhancement: any <select data-custom-dropdown> gets a
    SkidKeys-style custom dropdown. The native select stays in the DOM
    (hidden) so existing form logic reading select.value / form.<name>
    keeps working; picking an option sets the value and fires "change".

    Copyright (C) 2026 Skidleaks
*/

(function() {
    var enhanced = [];

    function createSvg(markup) {
        var holder = document.createElement("div");
        holder.innerHTML = markup;
        return holder.firstChild;
    }

    function chevronSvg() {
        return createSvg('<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>');
    }

    function checkSvg() {
        return createSvg('<svg class="dropdown-check" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7" /></svg>');
    }

    function close(entry) {
        entry.wrapper.classList.remove("open");
    }

    function syncOne(entry) {
        var select = entry.select;
        var opt = select.options[select.selectedIndex] || null;
        entry.label.textContent = opt ? opt.textContent : "Select";

        entry.optionButtons.forEach(function(btn) {
            var active = btn.dataset.value === select.value;
            btn.classList.toggle("active", active);
            var check = btn.querySelector(".dropdown-check");
            if (check) {
                check.style.display = active ? "" : "none";
            }
        });
    }

    function rebuild(entry) {
        var select = entry.select;
        entry.menu.innerHTML = "";
        entry.optionButtons = [];

        Array.prototype.forEach.call(select.options, function(opt) {
            var btn = document.createElement("button");
            btn.type = "button";
            btn.className = "dropdown-option" + (opt.value === select.value ? " active" : "");
            btn.dataset.value = opt.value;

            var span = document.createElement("span");
            span.textContent = opt.textContent;
            btn.appendChild(span);

            var check = checkSvg();
            if (opt.value !== select.value) {
                check.style.display = "none";
            }
            btn.appendChild(check);

            btn.addEventListener("click", function(event) {
                event.stopPropagation();
                select.value = opt.value;
                syncOne(entry);
                close(entry);
                select.dispatchEvent(new Event("change", { bubbles: true }));
            });

            entry.menu.appendChild(btn);
            entry.optionButtons.push(btn);
        });

        syncOne(entry);
    }

    function enhance(select) {
        if (select.dataset.customDropdownEnhanced) {
            return;
        }
        select.dataset.customDropdownEnhanced = "1";

        var wrapper = document.createElement("div");
        wrapper.className = "dropdown";

        var trigger = document.createElement("button");
        trigger.type = "button";
        trigger.className = "dropdown-trigger";

        var label = document.createElement("span");
        trigger.appendChild(label);
        trigger.appendChild(chevronSvg());

        var menu = document.createElement("div");
        menu.className = "dropdown-menu";

        wrapper.appendChild(trigger);
        wrapper.appendChild(menu);

        select.classList.add("custom-dropdown-hidden");
        select.parentNode.insertBefore(wrapper, select.nextSibling);

        var entry = {
            select: select,
            wrapper: wrapper,
            trigger: trigger,
            label: label,
            menu: menu,
            optionButtons: [],
        };
        enhanced.push(entry);

        trigger.addEventListener("click", function(event) {
            event.stopPropagation();
            var willOpen = !wrapper.classList.contains("open");
            enhanced.forEach(close);
            if (willOpen) {
                wrapper.classList.add("open");
            }
        });

        document.addEventListener("click", function(event) {
            if (!wrapper.contains(event.target)) {
                close(entry);
            }
        });

        document.addEventListener("keydown", function(event) {
            if (event.key === "Escape") {
                close(entry);
            }
        });

        // Keep the custom UI in sync when other code changes the value/options
        select.addEventListener("change", function() {
            syncOne(entry);
        });
        if (typeof MutationObserver !== "undefined") {
            new MutationObserver(function() {
                rebuild(entry);
            }).observe(select, { childList: true });
        }

        rebuild(entry);
    }

    function init() {
        document.querySelectorAll("select[data-custom-dropdown]").forEach(enhance);
    }

    // Called by page code after it sets select values programmatically
    window.syncCustomDropdowns = function() {
        enhanced.forEach(rebuild);
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
