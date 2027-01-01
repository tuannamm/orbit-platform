import { Node } from "@tiptap/core";
import { DOMSerializer, type Attrs, type DOMOutputSpec } from "@tiptap/pm/model";
import { messagesFor } from "./i18n/messages.ts";

function webUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 2048 || !URL.canParse(value)) return false;
  const url = new URL(value);
  return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
}

export function validMedia(name: string, a: Attrs) {
  if (name === "imageLink") return webUrl(a.url) && new URL(a.url).protocol === "https:";
  if (name === "youtube") return typeof a.id === "string" && /^[\w-]{11}$/.test(a.id);
  if (name === "bookmark") return webUrl(a.url) && typeof a.title === "string" && !!a.title.trim() &&
    a.title.length <= 200 && typeof a.description === "string" && a.description.length <= 500 &&
    (a.image === "" || (webUrl(a.image) && a.image.startsWith("https://")));
  if (["image", "attachment", "pdf"].includes(name)) return typeof a.id === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(a.id) &&
    typeof a.name === "string" && !!a.name.trim() && a.name.length <= 200 &&
    typeof a.mime === "string" && Number.isSafeInteger(a.size) && a.size > 0 && a.size <= 4 * 1024 * 1024;
  return true;
}

const external = { target: "_blank", rel: "noopener noreferrer" };

function layout(name: string, a: Attrs): DOMOutputSpec {
  const root = { "data-media": name };
  const frame = { loading: "lazy", referrerpolicy: "strict-origin-when-cross-origin" };
  if (name === "youtube") return ["figure", root,
    ["iframe", { ...frame, title: "YouTube", src: "https://www.youtube-nocookie.com/embed/" + a.id,
      allow: "encrypted-media; picture-in-picture; fullscreen", allowfullscreen: "" }],
    ["a", { ...external, href: "https://youtu.be/" + a.id }, "YouTube ↗"]];
  if (name === "bookmark") {
    const image: DOMOutputSpec[] = a.image ? [["img", { src: a.image, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }]] : [];
    return ["figure", root, ["a", { ...external, href: a.url }, ...image,
      ["span", ["strong", a.title], ["small", a.description], ["em", new URL(a.url).hostname]]]];
  }
  if (name === "imageLink") return ["figure", { ...root, "data-image-url": a.url },
    ["button", { type: "button", "data-preview": "", "aria-haspopup": "dialog" },
      ["img", { src: a.url, alt: messagesFor("en").notes.editor.imageLink, loading: "lazy", referrerpolicy: "no-referrer" }]]];
  const url = "/api/notes/files/" + a.id;
  if (name === "image") return ["figure", root, ["button", { type: "button", "data-preview": "", "aria-haspopup": "dialog" },
    ["img", { src: url, alt: a.name, loading: "lazy" }]]];
  const preview: DOMOutputSpec[] = name === "pdf" ? [["iframe", { ...frame, src: url, title: a.name }]] : [];
  return ["figure", root, ...preview, ["a", { ...external, href: name === "pdf" ? url : url + "?download=1" },
    ["strong", a.name], ["small", Math.ceil(a.size / 1024) + " KB " + (name === "pdf" ? "↗" : "↓")]]];
}

export const mediaNodes = ["image", "imageLink", "pdf", "attachment", "youtube", "bookmark"].map(name => Node.create({
  name, group: "block", atom: true,
  addAttributes() {
    if (name === "imageLink") return { url: { default: null, parseHTML: element => element.getAttribute("data-image-url") } };
    const keys = name === "youtube" ? ["id"] : name === "bookmark" ? ["url", "title", "description", "image"] : ["id", "name", "mime", "size"];
    return Object.fromEntries(keys.map(key => [key, { default: null }]));
  },
  parseHTML: () => name === "imageLink" ? [{ tag: 'figure[data-media="imageLink"]',
    getAttrs: element => validMedia(name, { url: element.getAttribute("data-image-url") }) ? {} : false }] : [],
  renderText: ({ node: { attrs } }) => name === "youtube" ? "https://youtu.be/" + attrs.id :
    name === "imageLink" ? attrs.url : name === "bookmark" ? [attrs.title, attrs.description, attrs.url].filter(Boolean).join(" ") : attrs.name,
  renderHTML: ({ node }) => layout(name, node.attrs),
  addNodeView() {
    return ({ editor, node, getPos }) => {
      const dom = DOMSerializer.renderSpec(document, layout(name, node.attrs)).dom as HTMLElement;
      const m = messagesFor(document.documentElement.lang === "vi" ? "vi" : "en").notes.editor;
      if (name === "imageLink") {
        const image = dom.querySelector("img")!;
        image.alt = m.imageLink;
        image.onerror = () => {
          const fallback = DOMSerializer.renderSpec(document, ["a", { ...external, href: node.attrs.url }, m.imageLinkError]).dom;
          image.parentElement?.replaceWith(fallback);
        };
      }
      const remove = document.createElement("button");
      remove.type = "button";
      remove.ariaLabel = m.removeMedia;
      remove.onclick = () => {
        const from = getPos();
        if (editor.isEditable && from != null) editor.chain().focus().deleteRange({ from, to: from + node.nodeSize }).run();
      };
      dom.append(remove);
      return { dom, stopEvent: event => event.target instanceof Element && !!event.target.closest("a,button,iframe") };
    };
  },
}));
