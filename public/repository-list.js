// La lista es una proyección de la biblioteca activa. No persiste datos ni consulta servicios.
const inactiveStatuses = new Set([
  "archivado", "archived", "deleted", "eliminado", "trash", "trashed", "obsolete", "obsoleto"
]);

const reservedPaths = new Set([
  "about", "account", "apps", "collections", "dashboard", "discussions", "enterprise",
  "events", "explore", "features", "help", "issues", "login", "marketplace",
  "new", "notifications", "orgs", "organizations", "pricing", "projects", "pulls",
  "search", "security", "settings", "site", "sponsors", "topics", "trending",
  "users", "workspaces", "groups", "admin", "snippets", "discover", "edu", "-"
]);

function repositoryName(url) {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2 || reservedPaths.has(parts[0].toLowerCase())) return "";
  let end = 2;
  if (host === "gitlab.com") {
    const marker = parts.indexOf("-");
    end = marker < 0 ? parts.length : marker;
  } else if (!["github.com", "codeberg.org", "bitbucket.org"].includes(host)) {
    return "";
  }
  const name = parts.slice(0, end);
  if (name.length < 2) return "";
  name[name.length - 1] = name.at(-1).replace(/\.git$/i, "");
  if (!name.every(part => /^[\w.-]+$/.test(part))) return "";
  return name.join("/");
}

const normalize = value => String(value ?? "").normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").toLowerCase();

const compare = new Intl.Collator("es", { sensitivity: "base", numeric: true });

export function buildRepositoryIndex(db) {
  const groups = new Map((db.groups || []).map(group => [group.id, group]));
  const categories = new Map(db.categories.map(item => [item.id, item]));
  const folders = new Map();
  for (const category of categories.values()) {
    const names = [];
    const visited = new Set();
    let groupId = null;
    let current = category;
    let archived = false;
    while (current && !visited.has(current.id)) {
      if (current.archived || groups.get(current.groupId)?.archived) {
        archived = true;
        break;
      }
      visited.add(current.id);
      names.unshift(current.name);
      groupId ||= current.groupId;
      current = categories.get(current.parentId);
    }
    if (archived) continue;
    const group = groups.get(groupId);
    if (group) names.unshift(group.name);
    folders.set(category.id, {
      value: "folder:" + category.id, label: names.join(" / "), groupId: group?.id
    });
  }

  const options = [
    { value: "all", label: "Todas las carpetas" },
    { value: "none", label: "Sin carpeta" },
    ...Array.from(groups.values()).filter(g => !g.archived)
      .map(g => ({ value: "group:" + g.id, label: g.name + " (grupo completo)" }))
      .sort((a, b) => compare.compare(a.label, b.label)),
    ...Array.from(folders.values()).sort((a, b) => compare.compare(a.label, b.label))
  ];

  const rows = [];
  let count = 0;
  for (const link of db.links) {
    if (link.archived || inactiveStatuses.has(String(link.status || "").trim().toLowerCase())) continue;
    const folder = folders.get(link.categoryId);
    if (categories.has(link.categoryId) && !folder) continue;
    let url;
    try { url = new URL(link.url); } catch { continue; }
    if (!["http:", "https:"].includes(url.protocol)) continue;
    const repo = repositoryName(url);
    if (repo) count++;
    const name = repo || String(link.title || "").trim() || url.hostname;
    const path = folder?.label || "Sin carpeta";
    const description = String(link.description || "").trim();
    const search = normalize([name, link.title, description, path, link.url,
      link.platform, ...(Array.isArray(link.tags) ? link.tags : [])].join(" "));
    rows.push({ link, name, path, description, search, repo,
      folder: folder?.value || "none", group: folder?.groupId ? "group:" + folder.groupId : null });
  }
  rows.sort((a, b) => compare.compare(a.name, b.name) || compare.compare(a.path, b.path));
  return { options, rows, count };
}

export function filterRepositoryRows(index, scope, includeAll, query) {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  return index.rows.filter(row =>
    (includeAll || row.repo) &&
    (scope === "all" || row.folder === scope || row.group === scope) &&
    terms.every(term => row.search.includes(term))
  );
}
