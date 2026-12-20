// Render both locales for GitHub Pages. Run node scripts/site/build.mjs after editing home.html.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const { JSDOM } = createRequire(new URL("../../apps/extension/package.json", import.meta.url))("jsdom");
const base = "https://octopusgarage.github.io/fluent-frame/";
const repo = "https://github.com/OctopusGarage/fluent-frame";
const template = readFileSync(new URL("home.html", import.meta.url), "utf8");
const locales = [
  ["en", "", "FluentFrame – Bilingual YouTube Subtitles for Chrome",
    "Translate English YouTube captions on device with a free, open-source Chrome extension. Add AI phrase notes, IPA and Anki exports with the optional helper."],
  ["zh-CN", "zh.html", "FluentFrame – YouTube 中英双语字幕翻译与英语学习 Chrome 插件",
    "免费开源的 YouTube 双语字幕插件，支持 Chrome 本地实时翻译英文字幕。搭配本地助手可生成 AI 短语笔记、查看难词音标、回放原句并导出 Anki 卡片。"],
];
function emit(file, content) {
  const path = new URL("../../site/" + file, import.meta.url);
  if (!process.argv.includes("--check")) writeFileSync(path, content);
  else if (readFileSync(path, "utf8") !== content) throw Error("Stale " + file + ". Run node scripts/site/build.mjs");
}

for (const [lang, path, title, description] of locales) {
  const dom = new JSDOM(template, {runScripts:"outside-only"});
  const doc = dom.window.document;
  const zh = lang === "zh-CN";
  doc.documentElement.lang = lang;
  doc.title = title;
  for (const el of doc.querySelectorAll("[data-zh]")) {
    if (zh) el.textContent = el.dataset.zh;
    el.removeAttribute("data-zh");
  }
  if (zh) {
    Object.assign(doc.querySelector("#language"), { href:"./", lang:"en", hreflang:"en", textContent:"English" });
    doc.querySelector("#prev").ariaLabel = "上一句";
    doc.querySelector("#next").ariaLabel = "下一句";
  }
  const url = base + path;
  const image = base + "preview.png";
  function head(tag, attributes) {
    const node = doc.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    doc.head.append(node, "\n");
    return node;
  }
  head("link", {rel:"canonical", href:url});
  for (const [hreflang, file] of [...locales, ["x-default",""]])
    head("link", {rel:"alternate", hreflang, href:base + file});
  for (const [name, content] of Object.entries({
    description, "og:title":title, "og:description":description, "og:type":"website", "og:url":url,
    "og:site_name":"FluentFrame", "og:locale":zh ? "zh_CN" : "en_US", "og:image":image,
    "og:image:alt":zh ? "FluentFrame 双语字幕与短语学习示例" : "FluentFrame bilingual captions and phrase card",
    "twitter:card":"summary_large_image", "twitter:title":title, "twitter:description":description, "twitter:image":image,
  })) head("meta", {[name.startsWith("og:") ? "property" : "name"]:name, content});
  head("script", {type:"application/ld+json"}).textContent = JSON.stringify({
    "@context":"https://schema.org", "@type":"SoftwareApplication", "@id":base+"#extension",
    name:"FluentFrame", url, description, image, applicationCategory:"EducationalApplication",
    operatingSystem:"Windows, macOS, Linux", softwareRequirements:"Desktop Google Chrome",
    inLanguage:["en","zh-CN"], isAccessibleForFree:true, license:repo+"/blob/main/LICENSE",
    author:{"@type":"Organization", name:"OctopusGarage", url:"https://github.com/OctopusGarage"},
    sameAs:repo, downloadUrl:doc.querySelector(".download").href,
    offers:{"@type":"Offer", price:"0", priceCurrency:"USD", url:url+"#install"},
  });
  emit(path || "index.html", dom.serialize()+"\n");
}
emit("sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  locales.map(([,path]) => '  <url><loc>'+base+path+'</loc></url>').join("\n") + '\n</urlset>\n');
