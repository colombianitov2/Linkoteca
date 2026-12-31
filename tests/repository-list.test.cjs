const test = require("node:test");
const assert = require("node:assert/strict");
const modulePromise = import("../public/repository-list.js");

function library() {
  return {
    groups: [{ id: "g", name: "Proyectos" }],
    categories: [
      { id: "a", name: "Biblioteca", groupId: "g" },
      { id: "b", name: "Móvil", parentId: "a" },
      { id: "c", name: "Móvil" }
    ],
    links: [
      { id: "1", categoryId: "a", url: "https://github.com/equipo/demo.git?ref=test", title: "Otra etiqueta" },
      { id: "2", categoryId: "b", url: "https://gitlab.com/org/dev/app/-/issues/8", description: "Aplicación móvil" },
      { id: "3", categoryId: "b", url: "https://example.org/guia", title: "Guía" },
      { id: "4", url: "https://codeberg.org/alice/tools" }
    ]
  };
}

test("los nombres salen de la URL y se conserva el destino original", async () => {
  const { buildRepositoryIndex, filterRepositoryRows } = await modulePromise;
  const db = library();
  db.links.push({ url: "https://bitbucket.org/equipo/demo2/src/main" });
  const before = structuredClone(db);
  const index = buildRepositoryIndex(db);
  assert.equal(index.count, 4);
  const repos = filterRepositoryRows(index, "all", false, "");
  assert.deepEqual(repos.map(row => row.name), ["alice/tools", "equipo/demo", "equipo/demo2", "org/dev/app"]);
  assert.equal(repos[1].link.url, before.links[0].url);
  assert.equal(repos[3].description, "Aplicación móvil");
  assert.deepEqual(db, before);
});

test("filtro directo por ID, grupo, subcarpeta y sin carpeta", async () => {
  const { buildRepositoryIndex, filterRepositoryRows } = await modulePromise;
  const index = buildRepositoryIndex(library());
  const ids = (scope, all = false) => filterRepositoryRows(index, scope, all, "").map(r => r.link.id).sort();
  assert.deepEqual(ids("folder:a"), ["1"]);
  assert.deepEqual(ids("folder:b"), ["2"]);
  assert.deepEqual(ids("folder:b", true), ["2", "3"]);
  assert.deepEqual(ids("folder:c"), []);
  assert.deepEqual(ids("group:g"), ["1", "2"]);
  assert.deepEqual(ids("none"), ["4"]);
  assert.equal(index.options.find(o => o.value === "folder:b").label, "Proyectos / Biblioteca / Móvil");
});

test("combina búsqueda y carpeta sin distinguir tildes ni mayúsculas", async () => {
  const { buildRepositoryIndex, filterRepositoryRows } = await modulePromise;
  const index = buildRepositoryIndex(library());
  assert.equal(filterRepositoryRows(index, "folder:b", false, "MOVIL org aplicacion").length, 1);
  assert.equal(filterRepositoryRows(index, "folder:a", false, "MOVIL").length, 0);
  assert.equal(filterRepositoryRows(index, "all", false, "otra etiqueta")[0].name, "equipo/demo");
});

test("excluye enlaces inactivos, carpetas y grupos archivados", async () => {
  const { buildRepositoryIndex } = await modulePromise;
  const db = library();
  db.links[3].archived = true;
  db.links.push({url: "https://github.com/user/del", status: "deleted"});
  db.categories[0].archived = true;
  assert.equal(buildRepositoryIndex(db).rows.length, 0);
  db.categories[0].archived = false;
  db.groups[0].archived = true;
  assert.equal(buildRepositoryIndex(db).rows.length, 0);
  db.groups[0].archived = false;
  assert.equal(buildRepositoryIndex(db).count, 2);
});

test("refleja altas, edición, traslados y bajas sin listas fijas", async () => {
  const { buildRepositoryIndex, filterRepositoryRows } = await modulePromise;
  const db = library();
  const rows = () => filterRepositoryRows(buildRepositoryIndex(db), "folder:d", false, "");
  db.categories.push({ id: "d", name: "Nueva", parentId: "b" });
  db.links.push({ id: "5", categoryId: "d", url: "https://github.com/user/test" });
  assert.equal(rows()[0].name, "user/test");
  db.categories.at(-1).name = "Pruebas";
  db.links.at(-1).description = "Nueva descripción";
  assert.match(rows()[0].path, /Móvil \/ Pruebas$/);
  assert.equal(rows()[0].description, "Nueva descripción");
  db.links.at(-1).categoryId = "a";
  assert.equal(rows().length, 0);
  db.links.pop();
  db.categories.pop();
  assert.ok(!buildRepositoryIndex(db).options.some(o => o.value === "folder:d"));
});

test("no confunde perfiles, páginas internas ni dominios parecidos, y excluye protocolos inseguros", async () => {
  const { buildRepositoryIndex } = await modulePromise;
  const urls = ["https://github.com/user", "https://github.com/topics/ai",
    "https://github.com.example.org/a/b", "https://github.com/orgs/demo/repositories",
    "javascript:alert(1)", "file:///tmp/x", "texto sin URL"];
  const index = buildRepositoryIndex({ categories: [], links: urls.map(url => ({url})) });
  assert.equal(index.count, 0);
  assert.equal(index.rows.length, 4);
});

test("una relación circular entre carpetas no bloquea la lista", async () => {
  const { buildRepositoryIndex } = await modulePromise;
  const db = library();
  db.categories[0].parentId = "b";
  assert.equal(buildRepositoryIndex(db).count, 3);
});
