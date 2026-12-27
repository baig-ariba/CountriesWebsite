let toggle = false;
const tButton = document.querySelector(".lightMode");
export function toggleFunction() {
    if (!tButton) {
        throw new Error("Button not working");
    }
    toggle = !toggle;
    tButton.classList.toggle("true", toggle);
    document.body.classList.toggle("true", toggle);
    tButton.innerHTML = toggle ? "&#127761; Dark Mode" : "&#127774; Light Mode";
}
//# sourceMappingURL=toggle.js.map