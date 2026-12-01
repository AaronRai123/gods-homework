const list = document.querySelector("#leaderboard-list");
const updated = document.querySelector("#leaderboard-updated");
const empty = document.querySelector("#leaderboard-empty");
const error = document.querySelector("#leaderboard-error");

function add(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

async function loadLeaderboard() {
  try {
    const response = await fetch("/data/leaderboard.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const contributors = Array.isArray(data.contributors) ? data.contributors : [];
    updated.textContent = `${Number(data.totalVerifiedSolves) || 0} verified solves`;
    list.replaceChildren();
    empty.hidden = contributors.length !== 0;

    contributors.forEach((contributor, index) => {
      const row = add(list, "li", "leaderboard-page-row");
      add(row, "span", "leaderboard-page-rank", String(index + 1));
      const identity = add(row, "div", "leaderboard-page-identity");
      const profile = add(identity, "a", "leaderboard-page-name", contributor.login);
      profile.href = contributor.profileUrl;
      profile.target = "_blank";
      profile.rel = "noreferrer";
      const solved = Number(contributor.verifiedSolves) || 0;
      add(row, "span", "leaderboard-page-score", `${solved} ${solved === 1 ? "solve" : "solves"}`);
    });
  } catch {
    updated.textContent = "";
    list.replaceChildren();
    error.hidden = false;
  }
}

loadLeaderboard();
