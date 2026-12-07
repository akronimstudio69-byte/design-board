"use strict";
(() => {
  // node_modules/html-to-image/es/util.js
  function resolveUrl(url, baseUrl) {
    if (url.match(/^[a-z]+:\/\//i)) {
      return url;
    }
    if (url.match(/^\/\//)) {
      return window.location.protocol + url;
    }
    if (url.match(/^[a-z]+:/i)) {
      return url;
    }
    const doc = document.implementation.createHTMLDocument();
    const base = doc.createElement("base");
    const a = doc.createElement("a");
    doc.head.appendChild(base);
    doc.body.appendChild(a);
    if (baseUrl) {
      base.href = baseUrl;
    }
    a.href = url;
    return a.href;
  }
  var uuid = /* @__PURE__ */ (() => {
    let counter = 0;
    const random = () => (
      // eslint-disable-next-line no-bitwise
      `0000${(Math.random() * 36 ** 4 << 0).toString(36)}`.slice(-4)
    );
    return () => {
      counter += 1;
      return `u${random()}${counter}`;
    };
  })();
  function toArray(arrayLike) {
    const arr = [];
    for (let i = 0, l = arrayLike.length; i < l; i++) {
      arr.push(arrayLike[i]);
    }
    return arr;
  }
  var styleProps = null;
  function getStyleProperties(options = {}) {
    if (styleProps) {
      return styleProps;
    }
    if (options.includeStyleProperties) {
      styleProps = options.includeStyleProperties;
      return styleProps;
    }
    styleProps = toArray(window.getComputedStyle(document.documentElement));
    return styleProps;
  }
  function px(node, styleProperty) {
    const win = node.ownerDocument.defaultView || window;
    const val = win.getComputedStyle(node).getPropertyValue(styleProperty);
    return val ? parseFloat(val.replace("px", "")) : 0;
  }
  function getNodeWidth(node) {
    const leftBorder = px(node, "border-left-width");
    const rightBorder = px(node, "border-right-width");
    return node.clientWidth + leftBorder + rightBorder;
  }
  function getNodeHeight(node) {
    const topBorder = px(node, "border-top-width");
    const bottomBorder = px(node, "border-bottom-width");
    return node.clientHeight + topBorder + bottomBorder;
  }
  function getImageSize(targetNode, options = {}) {
    const width = options.width || getNodeWidth(targetNode);
    const height = options.height || getNodeHeight(targetNode);
    return { width, height };
  }
  function getPixelRatio() {
    let ratio;
    let FINAL_PROCESS;
    try {
      FINAL_PROCESS = process;
    } catch (e) {
    }
    const val = FINAL_PROCESS && FINAL_PROCESS.env ? FINAL_PROCESS.env.devicePixelRatio : null;
    if (val) {
      ratio = parseInt(val, 10);
      if (Number.isNaN(ratio)) {
        ratio = 1;
      }
    }
    return ratio || window.devicePixelRatio || 1;
  }
  var canvasDimensionLimit = 16384;
  function checkCanvasDimensions(canvas) {
    if (canvas.width > canvasDimensionLimit || canvas.height > canvasDimensionLimit) {
      if (canvas.width > canvasDimensionLimit && canvas.height > canvasDimensionLimit) {
        if (canvas.width > canvas.height) {
          canvas.height *= canvasDimensionLimit / canvas.width;
          canvas.width = canvasDimensionLimit;
        } else {
          canvas.width *= canvasDimensionLimit / canvas.height;
          canvas.height = canvasDimensionLimit;
        }
      } else if (canvas.width > canvasDimensionLimit) {
        canvas.height *= canvasDimensionLimit / canvas.width;
        canvas.width = canvasDimensionLimit;
      } else {
        canvas.width *= canvasDimensionLimit / canvas.height;
        canvas.height = canvasDimensionLimit;
      }
    }
  }
  function createImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        img.decode().then(() => {
          requestAnimationFrame(() => resolve(img));
        });
      };
      img.onerror = reject;
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.src = url;
    });
  }
  async function svgToDataURL(svg) {
    return Promise.resolve().then(() => new XMLSerializer().serializeToString(svg)).then(encodeURIComponent).then((html) => `data:image/svg+xml;charset=utf-8,${html}`);
  }
  async function nodeToDataURL(node, width, height) {
    const xmlns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(xmlns, "svg");
    const foreignObject = document.createElementNS(xmlns, "foreignObject");
    svg.setAttribute("width", `${width}`);
    svg.setAttribute("height", `${height}`);
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    foreignObject.setAttribute("width", "100%");
    foreignObject.setAttribute("height", "100%");
    foreignObject.setAttribute("x", "0");
    foreignObject.setAttribute("y", "0");
    foreignObject.setAttribute("externalResourcesRequired", "true");
    svg.appendChild(foreignObject);
    foreignObject.appendChild(node);
    return svgToDataURL(svg);
  }
  var isInstanceOfElement = (node, instance) => {
    if (node instanceof instance)
      return true;
    const nodePrototype = Object.getPrototypeOf(node);
    if (nodePrototype === null)
      return false;
    return nodePrototype.constructor.name === instance.name || isInstanceOfElement(nodePrototype, instance);
  };

  // node_modules/html-to-image/es/clone-pseudos.js
  function formatCSSText(style) {
    const content = style.getPropertyValue("content");
    return `${style.cssText} content: '${content.replace(/'|"/g, "")}';`;
  }
  function formatCSSProperties(style, options) {
    return getStyleProperties(options).map((name) => {
      const value = style.getPropertyValue(name);
      const priority = style.getPropertyPriority(name);
      return `${name}: ${value}${priority ? " !important" : ""};`;
    }).join(" ");
  }
  function getPseudoElementStyle(className, pseudo, style, options) {
    const selector = `.${className}:${pseudo}`;
    const cssText = style.cssText ? formatCSSText(style) : formatCSSProperties(style, options);
    return document.createTextNode(`${selector}{${cssText}}`);
  }
  function clonePseudoElement(nativeNode, clonedNode, pseudo, options) {
    const style = window.getComputedStyle(nativeNode, pseudo);
    const content = style.getPropertyValue("content");
    if (content === "" || content === "none") {
      return;
    }
    const className = uuid();
    try {
      clonedNode.className = `${clonedNode.className} ${className}`;
    } catch (err) {
      return;
    }
    const styleElement = document.createElement("style");
    styleElement.appendChild(getPseudoElementStyle(className, pseudo, style, options));
    clonedNode.appendChild(styleElement);
  }
  function clonePseudoElements(nativeNode, clonedNode, options) {
    clonePseudoElement(nativeNode, clonedNode, ":before", options);
    clonePseudoElement(nativeNode, clonedNode, ":after", options);
  }

  // node_modules/html-to-image/es/mimes.js
  var WOFF = "application/font-woff";
  var JPEG = "image/jpeg";
  var mimes = {
    woff: WOFF,
    woff2: WOFF,
    ttf: "application/font-truetype",
    eot: "application/vnd.ms-fontobject",
    png: "image/png",
    jpg: JPEG,
    jpeg: JPEG,
    gif: "image/gif",
    tiff: "image/tiff",
    svg: "image/svg+xml",
    webp: "image/webp"
  };
  function getExtension(url) {
    const match = /\.([^./]*?)$/g.exec(url);
    return match ? match[1] : "";
  }
  function getMimeType(url) {
    const extension = getExtension(url).toLowerCase();
    return mimes[extension] || "";
  }

  // node_modules/html-to-image/es/dataurl.js
  function getContentFromDataUrl(dataURL) {
    return dataURL.split(/,/)[1];
  }
  function isDataUrl(url) {
    return url.search(/^(data:)/) !== -1;
  }
  function makeDataUrl(content, mimeType) {
    return `data:${mimeType};base64,${content}`;
  }
  async function fetchAsDataURL(url, init, process2) {
    const res = await fetch(url, init);
    if (res.status === 404) {
      throw new Error(`Resource "${res.url}" not found`);
    }
    const blob = await res.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onloadend = () => {
        try {
          resolve(process2({ res, result: reader.result }));
        } catch (error) {
          reject(error);
        }
      };
      reader.readAsDataURL(blob);
    });
  }
  var cache = {};
  function getCacheKey(url, contentType, includeQueryParams) {
    let key = url.replace(/\?.*/, "");
    if (includeQueryParams) {
      key = url;
    }
    if (/ttf|otf|eot|woff2?/i.test(key)) {
      key = key.replace(/.*\//, "");
    }
    return contentType ? `[${contentType}]${key}` : key;
  }
  async function resourceToDataURL(resourceUrl, contentType, options) {
    const cacheKey = getCacheKey(resourceUrl, contentType, options.includeQueryParams);
    if (cache[cacheKey] != null) {
      return cache[cacheKey];
    }
    if (options.cacheBust) {
      resourceUrl += (/\?/.test(resourceUrl) ? "&" : "?") + (/* @__PURE__ */ new Date()).getTime();
    }
    let dataURL;
    try {
      const content = await fetchAsDataURL(resourceUrl, options.fetchRequestInit, ({ res, result }) => {
        if (!contentType) {
          contentType = res.headers.get("Content-Type") || "";
        }
        return getContentFromDataUrl(result);
      });
      dataURL = makeDataUrl(content, contentType);
    } catch (error) {
      dataURL = options.imagePlaceholder || "";
      let msg = `Failed to fetch resource: ${resourceUrl}`;
      if (error) {
        msg = typeof error === "string" ? error : error.message;
      }
      if (msg) {
        console.warn(msg);
      }
    }
    cache[cacheKey] = dataURL;
    return dataURL;
  }

  // node_modules/html-to-image/es/clone-node.js
  async function cloneCanvasElement(canvas) {
    const dataURL = canvas.toDataURL();
    if (dataURL === "data:,") {
      return canvas.cloneNode(false);
    }
    return createImage(dataURL);
  }
  async function cloneVideoElement(video, options) {
    if (video.currentSrc) {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      canvas.width = video.clientWidth;
      canvas.height = video.clientHeight;
      ctx === null || ctx === void 0 ? void 0 : ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataURL2 = canvas.toDataURL();
      return createImage(dataURL2);
    }
    const poster = video.poster;
    const contentType = getMimeType(poster);
    const dataURL = await resourceToDataURL(poster, contentType, options);
    return createImage(dataURL);
  }
  async function cloneIFrameElement(iframe, options) {
    var _a;
    try {
      if ((_a = iframe === null || iframe === void 0 ? void 0 : iframe.contentDocument) === null || _a === void 0 ? void 0 : _a.body) {
        return await cloneNode(iframe.contentDocument.body, options, true);
      }
    } catch (_b) {
    }
    return iframe.cloneNode(false);
  }
  async function cloneSingleNode(node, options) {
    if (isInstanceOfElement(node, HTMLCanvasElement)) {
      return cloneCanvasElement(node);
    }
    if (isInstanceOfElement(node, HTMLVideoElement)) {
      return cloneVideoElement(node, options);
    }
    if (isInstanceOfElement(node, HTMLIFrameElement)) {
      return cloneIFrameElement(node, options);
    }
    return node.cloneNode(isSVGElement(node));
  }
  var isSlotElement = (node) => node.tagName != null && node.tagName.toUpperCase() === "SLOT";
  var isSVGElement = (node) => node.tagName != null && node.tagName.toUpperCase() === "SVG";
  async function cloneChildren(nativeNode, clonedNode, options) {
    var _a, _b;
    if (isSVGElement(clonedNode)) {
      return clonedNode;
    }
    let children = [];
    if (isSlotElement(nativeNode) && nativeNode.assignedNodes) {
      children = toArray(nativeNode.assignedNodes());
    } else if (isInstanceOfElement(nativeNode, HTMLIFrameElement) && ((_a = nativeNode.contentDocument) === null || _a === void 0 ? void 0 : _a.body)) {
      children = toArray(nativeNode.contentDocument.body.childNodes);
    } else {
      children = toArray(((_b = nativeNode.shadowRoot) !== null && _b !== void 0 ? _b : nativeNode).childNodes);
    }
    if (children.length === 0 || isInstanceOfElement(nativeNode, HTMLVideoElement)) {
      return clonedNode;
    }
    await children.reduce((deferred, child) => deferred.then(() => cloneNode(child, options)).then((clonedChild) => {
      if (clonedChild) {
        clonedNode.appendChild(clonedChild);
      }
    }), Promise.resolve());
    return clonedNode;
  }
  function cloneCSSStyle(nativeNode, clonedNode, options) {
    const targetStyle = clonedNode.style;
    if (!targetStyle) {
      return;
    }
    const sourceStyle = window.getComputedStyle(nativeNode);
    if (sourceStyle.cssText) {
      targetStyle.cssText = sourceStyle.cssText;
      targetStyle.transformOrigin = sourceStyle.transformOrigin;
    } else {
      getStyleProperties(options).forEach((name) => {
        let value = sourceStyle.getPropertyValue(name);
        if (name === "font-size" && value.endsWith("px")) {
          const reducedFont = Math.floor(parseFloat(value.substring(0, value.length - 2))) - 0.1;
          value = `${reducedFont}px`;
        }
        if (isInstanceOfElement(nativeNode, HTMLIFrameElement) && name === "display" && value === "inline") {
          value = "block";
        }
        if (name === "d" && clonedNode.getAttribute("d")) {
          value = `path(${clonedNode.getAttribute("d")})`;
        }
        targetStyle.setProperty(name, value, sourceStyle.getPropertyPriority(name));
      });
    }
  }
  function cloneInputValue(nativeNode, clonedNode) {
    if (isInstanceOfElement(nativeNode, HTMLTextAreaElement)) {
      clonedNode.innerHTML = nativeNode.value;
    }
    if (isInstanceOfElement(nativeNode, HTMLInputElement)) {
      clonedNode.setAttribute("value", nativeNode.value);
    }
  }
  function cloneSelectValue(nativeNode, clonedNode) {
    if (isInstanceOfElement(nativeNode, HTMLSelectElement)) {
      const clonedSelect = clonedNode;
      const selectedOption = Array.from(clonedSelect.children).find((child) => nativeNode.value === child.getAttribute("value"));
      if (selectedOption) {
        selectedOption.setAttribute("selected", "");
      }
    }
  }
  function decorate(nativeNode, clonedNode, options) {
    if (isInstanceOfElement(clonedNode, Element)) {
      cloneCSSStyle(nativeNode, clonedNode, options);
      clonePseudoElements(nativeNode, clonedNode, options);
      cloneInputValue(nativeNode, clonedNode);
      cloneSelectValue(nativeNode, clonedNode);
    }
    return clonedNode;
  }
  async function ensureSVGSymbols(clone, options) {
    const uses = clone.querySelectorAll ? clone.querySelectorAll("use") : [];
    if (uses.length === 0) {
      return clone;
    }
    const processedDefs = {};
    for (let i = 0; i < uses.length; i++) {
      const use = uses[i];
      const id = use.getAttribute("xlink:href");
      if (id) {
        const exist = clone.querySelector(id);
        const definition = document.querySelector(id);
        if (!exist && definition && !processedDefs[id]) {
          processedDefs[id] = await cloneNode(definition, options, true);
        }
      }
    }
    const nodes = Object.values(processedDefs);
    if (nodes.length) {
      const ns = "http://www.w3.org/1999/xhtml";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("xmlns", ns);
      svg.style.position = "absolute";
      svg.style.width = "0";
      svg.style.height = "0";
      svg.style.overflow = "hidden";
      svg.style.display = "none";
      const defs = document.createElementNS(ns, "defs");
      svg.appendChild(defs);
      for (let i = 0; i < nodes.length; i++) {
        defs.appendChild(nodes[i]);
      }
      clone.appendChild(svg);
    }
    return clone;
  }
  async function cloneNode(node, options, isRoot) {
    if (!isRoot && options.filter && !options.filter(node)) {
      return null;
    }
    return Promise.resolve(node).then((clonedNode) => cloneSingleNode(clonedNode, options)).then((clonedNode) => cloneChildren(node, clonedNode, options)).then((clonedNode) => decorate(node, clonedNode, options)).then((clonedNode) => ensureSVGSymbols(clonedNode, options));
  }

  // node_modules/html-to-image/es/embed-resources.js
  var URL_REGEX = /url\((['"]?)([^'"]+?)\1\)/g;
  var URL_WITH_FORMAT_REGEX = /url\([^)]+\)\s*format\((["']?)([^"']+)\1\)/g;
  var FONT_SRC_REGEX = /src:\s*(?:url\([^)]+\)\s*format\([^)]+\)[,;]\s*)+/g;
  function toRegex(url) {
    const escaped = url.replace(/([.*+?^${}()|\[\]\/\\])/g, "\\$1");
    return new RegExp(`(url\\(['"]?)(${escaped})(['"]?\\))`, "g");
  }
  function parseURLs(cssText) {
    const urls = [];
    cssText.replace(URL_REGEX, (raw, quotation, url) => {
      urls.push(url);
      return raw;
    });
    return urls.filter((url) => !isDataUrl(url));
  }
  async function embed(cssText, resourceURL, baseURL, options, getContentFromUrl) {
    try {
      const resolvedURL = baseURL ? resolveUrl(resourceURL, baseURL) : resourceURL;
      const contentType = getMimeType(resourceURL);
      let dataURL;
      if (getContentFromUrl) {
        const content = await getContentFromUrl(resolvedURL);
        dataURL = makeDataUrl(content, contentType);
      } else {
        dataURL = await resourceToDataURL(resolvedURL, contentType, options);
      }
      return cssText.replace(toRegex(resourceURL), `$1${dataURL}$3`);
    } catch (error) {
    }
    return cssText;
  }
  function filterPreferredFontFormat(str, { preferredFontFormat }) {
    return !preferredFontFormat ? str : str.replace(FONT_SRC_REGEX, (match) => {
      while (true) {
        const [src, , format] = URL_WITH_FORMAT_REGEX.exec(match) || [];
        if (!format) {
          return "";
        }
        if (format === preferredFontFormat) {
          return `src: ${src};`;
        }
      }
    });
  }
  function shouldEmbed(url) {
    return url.search(URL_REGEX) !== -1;
  }
  async function embedResources(cssText, baseUrl, options) {
    if (!shouldEmbed(cssText)) {
      return cssText;
    }
    const filteredCSSText = filterPreferredFontFormat(cssText, options);
    const urls = parseURLs(filteredCSSText);
    return urls.reduce((deferred, url) => deferred.then((css) => embed(css, url, baseUrl, options)), Promise.resolve(filteredCSSText));
  }

  // node_modules/html-to-image/es/embed-images.js
  async function embedProp(propName, node, options) {
    var _a;
    const propValue = (_a = node.style) === null || _a === void 0 ? void 0 : _a.getPropertyValue(propName);
    if (propValue) {
      const cssString = await embedResources(propValue, null, options);
      node.style.setProperty(propName, cssString, node.style.getPropertyPriority(propName));
      return true;
    }
    return false;
  }
  async function embedBackground(clonedNode, options) {
    ;
    await embedProp("background", clonedNode, options) || await embedProp("background-image", clonedNode, options);
    await embedProp("mask", clonedNode, options) || await embedProp("-webkit-mask", clonedNode, options) || await embedProp("mask-image", clonedNode, options) || await embedProp("-webkit-mask-image", clonedNode, options);
  }
  async function embedImageNode(clonedNode, options) {
    const isImageElement = isInstanceOfElement(clonedNode, HTMLImageElement);
    if (!(isImageElement && !isDataUrl(clonedNode.src)) && !(isInstanceOfElement(clonedNode, SVGImageElement) && !isDataUrl(clonedNode.href.baseVal))) {
      return;
    }
    const url = isImageElement ? clonedNode.src : clonedNode.href.baseVal;
    const dataURL = await resourceToDataURL(url, getMimeType(url), options);
    await new Promise((resolve, reject) => {
      clonedNode.onload = resolve;
      clonedNode.onerror = options.onImageErrorHandler ? (...attributes) => {
        try {
          resolve(options.onImageErrorHandler(...attributes));
        } catch (error) {
          reject(error);
        }
      } : reject;
      const image = clonedNode;
      if (image.decode) {
        image.decode = resolve;
      }
      if (image.loading === "lazy") {
        image.loading = "eager";
      }
      if (isImageElement) {
        clonedNode.srcset = "";
        clonedNode.src = dataURL;
      } else {
        clonedNode.href.baseVal = dataURL;
      }
    });
  }
  async function embedChildren(clonedNode, options) {
    const children = toArray(clonedNode.childNodes);
    const deferreds = children.map((child) => embedImages(child, options));
    await Promise.all(deferreds).then(() => clonedNode);
  }
  async function embedImages(clonedNode, options) {
    if (isInstanceOfElement(clonedNode, Element)) {
      await embedBackground(clonedNode, options);
      await embedImageNode(clonedNode, options);
      await embedChildren(clonedNode, options);
    }
  }

  // node_modules/html-to-image/es/apply-style.js
  function applyStyle(node, options) {
    const { style } = node;
    if (options.backgroundColor) {
      style.backgroundColor = options.backgroundColor;
    }
    if (options.width) {
      style.width = `${options.width}px`;
    }
    if (options.height) {
      style.height = `${options.height}px`;
    }
    const manual = options.style;
    if (manual != null) {
      Object.keys(manual).forEach((key) => {
        style[key] = manual[key];
      });
    }
    return node;
  }

  // node_modules/html-to-image/es/embed-webfonts.js
  var cssFetchCache = {};
  async function fetchCSS(url) {
    let cache2 = cssFetchCache[url];
    if (cache2 != null) {
      return cache2;
    }
    const res = await fetch(url);
    const cssText = await res.text();
    cache2 = { url, cssText };
    cssFetchCache[url] = cache2;
    return cache2;
  }
  async function embedFonts(data, options) {
    let cssText = data.cssText;
    const regexUrl = /url\(["']?([^"')]+)["']?\)/g;
    const fontLocs = cssText.match(/url\([^)]+\)/g) || [];
    const loadFonts = fontLocs.map(async (loc) => {
      let url = loc.replace(regexUrl, "$1");
      if (!url.startsWith("https://")) {
        url = new URL(url, data.url).href;
      }
      return fetchAsDataURL(url, options.fetchRequestInit, ({ result }) => {
        cssText = cssText.replace(loc, `url(${result})`);
        return [loc, result];
      });
    });
    return Promise.all(loadFonts).then(() => cssText);
  }
  function parseCSS(source) {
    if (source == null) {
      return [];
    }
    const result = [];
    const commentsRegex = /(\/\*[\s\S]*?\*\/)/gi;
    let cssText = source.replace(commentsRegex, "");
    const keyframesRegex = new RegExp("((@.*?keyframes [\\s\\S]*?){([\\s\\S]*?}\\s*?)})", "gi");
    while (true) {
      const matches = keyframesRegex.exec(cssText);
      if (matches === null) {
        break;
      }
      result.push(matches[0]);
    }
    cssText = cssText.replace(keyframesRegex, "");
    const importRegex = /@import[\s\S]*?url\([^)]*\)[\s\S]*?;/gi;
    const combinedCSSRegex = "((\\s*?(?:\\/\\*[\\s\\S]*?\\*\\/)?\\s*?@media[\\s\\S]*?){([\\s\\S]*?)}\\s*?})|(([\\s\\S]*?){([\\s\\S]*?)})";
    const unifiedRegex = new RegExp(combinedCSSRegex, "gi");
    while (true) {
      let matches = importRegex.exec(cssText);
      if (matches === null) {
        matches = unifiedRegex.exec(cssText);
        if (matches === null) {
          break;
        } else {
          importRegex.lastIndex = unifiedRegex.lastIndex;
        }
      } else {
        unifiedRegex.lastIndex = importRegex.lastIndex;
      }
      result.push(matches[0]);
    }
    return result;
  }
  async function getCSSRules(styleSheets, options) {
    const ret = [];
    const deferreds = [];
    styleSheets.forEach((sheet) => {
      if ("cssRules" in sheet) {
        try {
          toArray(sheet.cssRules || []).forEach((item, index) => {
            if (item.type === CSSRule.IMPORT_RULE) {
              let importIndex = index + 1;
              const url = item.href;
              const deferred = fetchCSS(url).then((metadata) => embedFonts(metadata, options)).then((cssText) => parseCSS(cssText).forEach((rule) => {
                try {
                  sheet.insertRule(rule, rule.startsWith("@import") ? importIndex += 1 : sheet.cssRules.length);
                } catch (error) {
                  console.error("Error inserting rule from remote css", {
                    rule,
                    error
                  });
                }
              })).catch((e) => {
                console.error("Error loading remote css", e.toString());
              });
              deferreds.push(deferred);
            }
          });
        } catch (e) {
          const inline = styleSheets.find((a) => a.href == null) || document.styleSheets[0];
          if (sheet.href != null) {
            deferreds.push(fetchCSS(sheet.href).then((metadata) => embedFonts(metadata, options)).then((cssText) => parseCSS(cssText).forEach((rule) => {
              inline.insertRule(rule, inline.cssRules.length);
            })).catch((err) => {
              console.error("Error loading remote stylesheet", err);
            }));
          }
          console.error("Error inlining remote css file", e);
        }
      }
    });
    return Promise.all(deferreds).then(() => {
      styleSheets.forEach((sheet) => {
        if ("cssRules" in sheet) {
          try {
            toArray(sheet.cssRules || []).forEach((item) => {
              ret.push(item);
            });
          } catch (e) {
            console.error(`Error while reading CSS rules from ${sheet.href}`, e);
          }
        }
      });
      return ret;
    });
  }
  function getWebFontRules(cssRules) {
    return cssRules.filter((rule) => rule.type === CSSRule.FONT_FACE_RULE).filter((rule) => shouldEmbed(rule.style.getPropertyValue("src")));
  }
  async function parseWebFontRules(node, options) {
    if (node.ownerDocument == null) {
      throw new Error("Provided element is not within a Document");
    }
    const styleSheets = toArray(node.ownerDocument.styleSheets);
    const cssRules = await getCSSRules(styleSheets, options);
    return getWebFontRules(cssRules);
  }
  function normalizeFontFamily(font) {
    return font.trim().replace(/["']/g, "");
  }
  function getUsedFonts(node) {
    const fonts = /* @__PURE__ */ new Set();
    function traverse(node2) {
      const fontFamily = node2.style.fontFamily || getComputedStyle(node2).fontFamily;
      fontFamily.split(",").forEach((font) => {
        fonts.add(normalizeFontFamily(font));
      });
      Array.from(node2.children).forEach((child) => {
        if (child instanceof HTMLElement) {
          traverse(child);
        }
      });
    }
    traverse(node);
    return fonts;
  }
  async function getWebFontCSS(node, options) {
    const rules = await parseWebFontRules(node, options);
    const usedFonts = getUsedFonts(node);
    const cssTexts = await Promise.all(rules.filter((rule) => usedFonts.has(normalizeFontFamily(rule.style.fontFamily))).map((rule) => {
      const baseUrl = rule.parentStyleSheet ? rule.parentStyleSheet.href : null;
      return embedResources(rule.cssText, baseUrl, options);
    }));
    return cssTexts.join("\n");
  }
  async function embedWebFonts(clonedNode, options) {
    const cssText = options.fontEmbedCSS != null ? options.fontEmbedCSS : options.skipFonts ? null : await getWebFontCSS(clonedNode, options);
    if (cssText) {
      const styleNode = document.createElement("style");
      const sytleContent = document.createTextNode(cssText);
      styleNode.appendChild(sytleContent);
      if (clonedNode.firstChild) {
        clonedNode.insertBefore(styleNode, clonedNode.firstChild);
      } else {
        clonedNode.appendChild(styleNode);
      }
    }
  }

  // node_modules/html-to-image/es/index.js
  async function toSvg(node, options = {}) {
    const { width, height } = getImageSize(node, options);
    const clonedNode = await cloneNode(node, options, true);
    await embedWebFonts(clonedNode, options);
    await embedImages(clonedNode, options);
    applyStyle(clonedNode, options);
    const datauri = await nodeToDataURL(clonedNode, width, height);
    return datauri;
  }
  async function toCanvas(node, options = {}) {
    const { width, height } = getImageSize(node, options);
    const svg = await toSvg(node, options);
    const img = await createImage(svg);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    const ratio = options.pixelRatio || getPixelRatio();
    const canvasWidth = options.canvasWidth || width;
    const canvasHeight = options.canvasHeight || height;
    canvas.width = canvasWidth * ratio;
    canvas.height = canvasHeight * ratio;
    if (!options.skipAutoScale) {
      checkCanvasDimensions(canvas);
    }
    canvas.style.width = `${canvasWidth}`;
    canvas.style.height = `${canvasHeight}`;
    if (options.backgroundColor) {
      context.fillStyle = options.backgroundColor;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  async function toJpeg(node, options = {}) {
    const canvas = await toCanvas(node, options);
    return canvas.toDataURL("image/jpeg", options.quality || 1);
  }

  // server/overlay-client.ts
  (() => {
    const scriptEl = document.getElementById("__db-overlay-script");
    const variantId = scriptEl?.getAttribute("data-variant-id") || "Main_1";
    const device = scriptEl?.getAttribute("data-device") || "desktop";
    const targetWidth = Number(scriptEl?.getAttribute("data-width")) || (device === "mobile" ? 390 : 1440);
    const targetHeight = Number(scriptEl?.getAttribute("data-height")) || (device === "mobile" ? 844 : 900);
    const projectDir = scriptEl?.getAttribute("data-project") || "";
    const isExport = scriptEl?.getAttribute("data-export") === "1";
    const isSnapshotOnly = scriptEl?.getAttribute("data-snapshot") === "1" || isExport;
    let mode = scriptEl?.getAttribute("data-initial-mode") || "select";
    if (window.__dbOverlayMounted) return;
    window.__dbOverlayMounted = true;
    try {
      const rawTexts = scriptEl?.getAttribute("data-text-overrides") || "[]";
      const parsedTexts = JSON.parse(rawTexts);
      const applyPendingTexts = () => {
        parsedTexts.forEach((item) => {
          try {
            const el = document.querySelector(item.selector);
            if (!el) return;
            if (item.html !== void 0) {
              el.innerHTML = item.html;
            } else if (item.text !== void 0) {
              el.innerText = item.text;
            }
          } catch {
          }
        });
      };
      if (document.readyState === "loading") {
        window.addEventListener("DOMContentLoaded", applyPendingTexts, { once: true });
      } else {
        applyPendingTexts();
      }
    } catch {
    }
    function applyImageToElement(el, kind, src) {
      if (kind === "bg") {
        el.style.setProperty("background-image", `url("${src}")`, "important");
        return;
      }
      if (el instanceof HTMLImageElement) {
        el.removeAttribute("srcset");
        el.removeAttribute("sizes");
        const pic = el.closest("picture");
        if (pic) pic.querySelectorAll("source").forEach((srcEl) => srcEl.remove());
        el.src = src;
      }
    }
    try {
      const parsedImages = JSON.parse(scriptEl?.getAttribute("data-image-overrides") || "[]");
      if (parsedImages.length > 0) {
        const applyPendingImages = () => parsedImages.forEach((item) => {
          try {
            const el = document.querySelector(item.selector);
            if (el && item.src) applyImageToElement(el, item.kind, item.src);
          } catch {
          }
        });
        if (document.readyState === "loading") {
          window.addEventListener("DOMContentLoaded", applyPendingImages, { once: true });
        } else {
          applyPendingImages();
        }
        window.addEventListener("load", applyPendingImages, { once: true });
        window.setTimeout(applyPendingImages, 600);
      }
    } catch {
    }
    document.documentElement.setAttribute("data-db-mode", isSnapshotOnly ? "play" : mode);
    const styleEl = document.createElement("style");
    styleEl.setAttribute("data-db-ignore", "1");
    styleEl.textContent = `
    html[data-db-mode="select"],
    html[data-db-mode="select"] body {
      cursor: default !important;
    }
    html[data-db-mode="comment"],
    html[data-db-mode="comment"] body {
      cursor: crosshair !important;
    }
    html[data-db-mode="text"],
    html[data-db-mode="text"] body {
      cursor: text !important;
    }
    #__db-hover-box {
      position: fixed;
      pointer-events: none !important;
      z-index: 2147483644;
      border: 1.5px solid rgba(59, 130, 246, 0.85);
      background: rgba(59, 130, 246, 0.05);
      border-radius: 3px;
      display: none;
    }
    html[data-db-mode="comment"] #__db-hover-box {
      border-color: #d93829;
      background: rgba(217, 56, 41, 0.06);
    }
    #__db-select-box {
      position: fixed;
      pointer-events: none !important;
      z-index: 2147483645;
      border: 2px solid #3b82f6;
      border-radius: 2px;
      display: none;
      box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.35);
    }
    #__db-hover-label,
    #__db-select-label {
      position: absolute;
      left: -1px;
      top: -22px;
      background: #2563eb;
      color: #ffffff;
      font: 600 11px/1.2 -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
      padding: 3px 7px;
      border-radius: 4px;
      white-space: nowrap;
      pointer-events: none !important;
    }
    html[data-db-mode="comment"] #__db-hover-label {
      background: #d93829;
    }
    #__db-tweak-veil {
      position: fixed;
      inset: 0;
      width: 100vw;
      height: 100vh;
      pointer-events: none !important;
      z-index: 2147483643;
      display: none;
    }
    [data-db-editing="1"] {
      outline: 2px solid #3b82f6 !important;
      outline-offset: 3px !important;
      background: rgba(59, 130, 246, 0.08) !important;
      border-radius: 3px;
      cursor: text !important;
      user-select: text !important;
      -webkit-user-select: text !important;
    }
  `;
    document.head.appendChild(styleEl);
    const hoverBox = document.createElement("div");
    hoverBox.id = "__db-hover-box";
    hoverBox.setAttribute("data-db-ignore", "1");
    const hoverLabel = document.createElement("div");
    hoverLabel.id = "__db-hover-label";
    hoverLabel.setAttribute("data-db-ignore", "1");
    hoverBox.appendChild(hoverLabel);
    const selectBox = document.createElement("div");
    selectBox.id = "__db-select-box";
    selectBox.setAttribute("data-db-ignore", "1");
    const selectLabel = document.createElement("div");
    selectLabel.id = "__db-select-label";
    selectLabel.setAttribute("data-db-ignore", "1");
    selectBox.appendChild(selectLabel);
    document.body.appendChild(hoverBox);
    document.body.appendChild(selectBox);
    let selectedEl = null;
    let editingEl = null;
    let justDragged = false;
    let editingFinish = null;
    function isolateSiteEvent(e) {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    }
    function isIgnoredNode(node) {
      if (!node) return true;
      if (node instanceof HTMLElement) {
        if (node.hasAttribute("data-db-ignore") || node.closest('[data-db-ignore="1"]')) {
          return true;
        }
      }
      return false;
    }
    function rgbToHex(rgb) {
      if (!rgb || rgb === "transparent" || rgb === "rgba(0, 0, 0, 0)") return "#000000";
      if (rgb.startsWith("#")) {
        return rgb.length === 4 ? `#${rgb[1]}${rgb[1]}${rgb[2]}${rgb[2]}${rgb[3]}${rgb[3]}` : rgb.slice(0, 7);
      }
      const m = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
      if (!m) return "#18181d";
      const hex = (n) => Number(n).toString(16).padStart(2, "0");
      return `#${hex(m[1])}${hex(m[2])}${hex(m[3])}`;
    }
    function formatTagBadge(el) {
      const tag = el.tagName.toLowerCase();
      const id = el.id ? `#${el.id}` : "";
      const cls = !id && typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).filter((c) => !c.startsWith("__db")).slice(0, 2).join(".") : "";
      return `${tag}${id}${cls}`;
    }
    function classifyNodeKind(el) {
      const tag = el.tagName.toLowerCase();
      const st = window.getComputedStyle(el);
      if (tag === "button" || tag === "a" && st.display.includes("flex")) return "button";
      if (["h1", "h2", "h3", "h4", "h5", "p", "span", "a", "label", "li"].includes(tag)) return "text";
      if (["img", "svg", "video", "canvas", "picture"].includes(tag)) return "media";
      if (st.display.includes("grid")) return "grid";
      if (st.display.includes("flex") && st.flexDirection.startsWith("row")) return "row";
      if (["section", "header", "footer", "main", "article", "nav"].includes(tag)) return "section";
      return "group";
    }
    function formatLayerLabel(el) {
      const tag = el.tagName.toLowerCase();
      const kind = classifyNodeKind(el);
      if (kind === "text" || kind === "button") {
        const txt = (el.innerText || "").replace(/\s+/g, " ").trim();
        const prefix = /^h[1-6]$/.test(tag) ? "Heading" : kind === "button" ? "Button" : "Text";
        return txt ? `${prefix} "${txt.slice(0, 18)}${txt.length > 18 ? "\u2026" : ""}"` : formatTagBadge(el);
      }
      const cls = typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).filter((c) => !c.startsWith("__db")).slice(0, 1).join("") : el.id ? `#${el.id}` : "";
      const base = kind === "grid" ? "Grid" : kind === "row" ? "Row" : kind === "section" ? "Section" : kind === "media" ? tag.toUpperCase() : "Group";
      return `${base} ${cls}`.trim();
    }
    function buildSelector(el) {
      const cid = el.getAttribute("data-cid");
      if (cid) return `[data-cid="${cid}"]`;
      if (el.id) return `${el.tagName.toLowerCase()}#${el.id}`;
      const parts = [];
      let cur = el;
      let depth = 0;
      while (cur && cur !== document.body && depth < 4) {
        let part = cur.tagName.toLowerCase();
        if (cur.id) {
          parts.unshift(`${part}#${cur.id}`);
          break;
        }
        const curCid = cur.getAttribute("data-cid");
        if (curCid) {
          parts.unshift(`[data-cid="${curCid}"]`);
          break;
        }
        if (typeof cur.className === "string" && cur.className.trim()) {
          const cleanCls = cur.className.trim().split(/\s+/).filter((c) => !c.startsWith("__db")).slice(0, 2);
          if (cleanCls.length) part += "." + cleanCls.join(".");
        } else if (cur.parentElement) {
          const siblings = Array.from(cur.parentElement.children).filter(
            (s) => s.tagName === cur.tagName
          );
          if (siblings.length > 1) {
            part += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
          }
        }
        parts.unshift(part);
        cur = cur.parentElement;
        depth++;
      }
      return parts.join(" > ") || el.tagName.toLowerCase();
    }
    function extractRootTokens() {
      const map = /* @__PURE__ */ new Map();
      const rootStyle = window.getComputedStyle(document.documentElement);
      for (let i = 0; i < document.styleSheets.length; i++) {
        let rules;
        try {
          rules = document.styleSheets[i].cssRules;
        } catch {
          continue;
        }
        for (let j = 0; j < rules.length; j++) {
          const rule = rules[j];
          if (rule instanceof CSSStyleRule && (rule.selectorText === ":root" || rule.selectorText === "html" || rule.selectorText === "body")) {
            for (let k = 0; k < rule.style.length; k++) {
              const prop = rule.style[k];
              if (prop.startsWith("--")) {
                const liveVal = rootStyle.getPropertyValue(prop).trim() || rule.style.getPropertyValue(prop).trim();
                if (liveVal) map.set(prop, liveVal);
              }
            }
          }
        }
      }
      for (let k = 0; k < document.documentElement.style.length; k++) {
        const prop = document.documentElement.style[k];
        if (prop.startsWith("--")) {
          const val = rootStyle.getPropertyValue(prop).trim();
          if (val) map.set(prop, val);
        }
      }
      const out = [];
      map.forEach((value, name) => {
        const lower = `${name} ${value}`.toLowerCase();
        let kind = "other";
        if (value.startsWith("#") || value.startsWith("rgb") || value.startsWith("hsl") || lower.includes("color") || lower.includes("bg") || lower.includes("ink") || lower.includes("accent")) {
          kind = "color";
        } else if (lower.includes("font")) {
          kind = "font";
        } else if (/^\d+(\.\d+)?(px|rem|em|vw|%)$/.test(value) || lower.includes("radius") || lower.includes("space")) {
          kind = "size";
        }
        out.push({ name, value, kind });
      });
      return out.slice(0, 28);
    }
    const VAR_REF = /var\(\s*(--[A-Za-z0-9_-]+)/g;
    const DECL_RE = /(--[A-Za-z0-9_-]+|[a-zA-Z-]+)\s*:\s*([^;]*var\([^;]*)/g;
    let varIndex = null;
    let varIndexAt = 0;
    let tweakScanNames = [];
    let tweakShown = null;
    let lastTweakHoverKey = "";
    function invalidateVarIndex() {
      varIndex = null;
    }
    function collectVarDecls(cssText, target, idx) {
      if (!cssText || !cssText.includes("var(")) return;
      DECL_RE.lastIndex = 0;
      let m;
      while (m = DECL_RE.exec(cssText)) {
        const prop = m[1];
        const value = m[2];
        VAR_REF.lastIndex = 0;
        let v;
        while (v = VAR_REF.exec(value)) {
          const name = v[1];
          if (prop.startsWith("--")) {
            if (!idx.readers.has(name)) idx.readers.set(name, /* @__PURE__ */ new Set());
            idx.readers.get(name).add(prop);
          } else {
            if (!idx.direct.has(name)) idx.direct.set(name, []);
            idx.direct.get(name).push({ target, prop });
          }
        }
      }
    }
    function walkCssRules(rules, idx) {
      for (let i = 0; i < rules.length; i++) {
        const rule = rules[i];
        if (rule instanceof CSSStyleRule) {
          collectVarDecls(rule.style.cssText, rule.selectorText, idx);
        }
        const nested = rule.cssRules;
        if (nested && nested.length) {
          try {
            walkCssRules(nested, idx);
          } catch {
          }
        }
      }
    }
    function getVarIndex() {
      const now = Date.now();
      if (varIndex && now - varIndexAt < 5e3) return varIndex;
      const idx = { direct: /* @__PURE__ */ new Map(), readers: /* @__PURE__ */ new Map(), usesCache: /* @__PURE__ */ new Map() };
      for (let i = 0; i < document.styleSheets.length; i++) {
        const sheet = document.styleSheets[i];
        if (sheet.ownerNode instanceof HTMLElement && sheet.ownerNode.hasAttribute("data-db-ignore")) {
          continue;
        }
        let rules;
        try {
          rules = sheet.cssRules;
        } catch {
          continue;
        }
        walkCssRules(rules, idx);
      }
      document.querySelectorAll("[style]").forEach((el) => {
        if (isIgnoredNode(el)) return;
        collectVarDecls(el.getAttribute("style") || "", el, idx);
      });
      varIndex = idx;
      varIndexAt = now;
      return idx;
    }
    function elementsForSelector(selector) {
      const clean = selector.replace(/::?(before|after|placeholder|selection|marker|first-line|first-letter|backdrop)\b/gi, "").replace(/:(hover|focus|focus-visible|focus-within|active|visited)\b/gi, "");
      try {
        return Array.from(document.querySelectorAll(clean.trim() || "*")).filter(
          (el) => !isIgnoredNode(el)
        );
      } catch {
        return [];
      }
    }
    function usesOfVar(name) {
      const idx = getVarIndex();
      const cached = idx.usesCache.get(name);
      if (cached) return cached;
      const elements = /* @__PURE__ */ new Set();
      const props = /* @__PURE__ */ new Set();
      const seen = /* @__PURE__ */ new Set();
      const queue = [name];
      while (queue.length) {
        const cur = queue.shift();
        if (seen.has(cur)) continue;
        seen.add(cur);
        (idx.direct.get(cur) || []).forEach((use) => {
          props.add(use.prop);
          if (typeof use.target === "string") {
            elementsForSelector(use.target).forEach((el) => elements.add(el));
          } else {
            elements.add(use.target);
          }
        });
        (idx.readers.get(cur) || /* @__PURE__ */ new Set()).forEach((r) => queue.push(r));
      }
      const out = { elements, props };
      idx.usesCache.set(name, out);
      return out;
    }
    function tweakNamesForElement(el) {
      if (!el || tweakScanNames.length === 0) return [];
      const chain = [];
      let cur = el;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        chain.push(cur);
        cur = cur.parentElement;
      }
      return tweakScanNames.filter((name) => {
        const uses = usesOfVar(name).elements;
        return chain.some((node) => uses.has(node));
      });
    }
    function postTweakCounts() {
      const counts = {};
      tweakScanNames.forEach((name) => {
        counts[name] = usesOfVar(name).elements.size;
      });
      window.parent.postMessage(
        { source: "design-board-frame", type: "tweak-uses", variantId, device, counts },
        "*"
      );
    }
    function postSelectionTweaks() {
      window.parent.postMessage(
        {
          source: "design-board-frame",
          type: "tweak-selection",
          variantId,
          device,
          names: tweakNamesForElement(selectedEl)
        },
        "*"
      );
    }
    const tweakVeil = document.createElement("canvas");
    tweakVeil.id = "__db-tweak-veil";
    tweakVeil.setAttribute("data-db-ignore", "1");
    document.body.appendChild(tweakVeil);
    function pageBackground() {
      const b = window.getComputedStyle(document.body).backgroundColor;
      if (b && b !== "rgba(0, 0, 0, 0)" && b !== "transparent") return b;
      const h = window.getComputedStyle(document.documentElement).backgroundColor;
      if (h && h !== "rgba(0, 0, 0, 0)" && h !== "transparent") return h;
      return "#ffffff";
    }
    function drawTweakVeil() {
      if (!tweakShown) {
        tweakVeil.style.display = "none";
        return;
      }
      const { elements, props } = usesOfVar(tweakShown);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const dpr = window.devicePixelRatio || 1;
      tweakVeil.style.display = "block";
      tweakVeil.width = Math.round(vw * dpr);
      tweakVeil.height = Math.round(vh * dpr);
      const ctx = tweakVeil.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, vw, vh);
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = pageBackground();
      ctx.fillRect(0, 0, vw, vh);
      ctx.globalAlpha = 1;
      const rects = [];
      elements.forEach((el) => {
        if (!el.isConnected) return;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return;
        if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) return;
        rects.push(r);
      });
      ctx.globalCompositeOperation = "destination-out";
      rects.forEach((r) => ctx.fillRect(r.left - 2, r.top - 2, r.width + 4, r.height + 4));
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "#3b82f6";
      ctx.lineWidth = 1.5;
      rects.forEach((r) => ctx.strokeRect(r.left - 2, r.top - 2, r.width + 4, r.height + 4));
      const propList = Array.from(props);
      const label = `${tweakShown} \xB7 ${elements.size} \u044D\u043B.${propList.length ? ` \xB7 ${propList.slice(0, 2).join(", ")}${propList.length > 2 ? ` +${propList.length - 2}` : ""}` : ""}`;
      ctx.font = "600 11px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = "#2563eb";
      ctx.fillRect(8, 8, tw + 14, 20);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, 15, 22);
    }
    function postTweakHover(target) {
      if (tweakScanNames.length === 0) return;
      const names = target ? tweakNamesForElement(target) : [];
      const key = names.join("|");
      if (key === lastTweakHoverKey) return;
      lastTweakHoverKey = key;
      window.parent.postMessage(
        { source: "design-board-frame", type: "tweak-hover", variantId, device, names },
        "*"
      );
    }
    function buildChildNodes(el, depth) {
      const out = [];
      const kids = Array.from(el.children);
      for (let i = 0; i < kids.length && out.length < 40; i++) {
        const child = kids[i];
        if (!(child instanceof HTMLElement) || isIgnoredNode(child)) continue;
        if (["SCRIPT", "STYLE", "LINK", "META", "TEMPLATE", "NOSCRIPT", "BR"].includes(child.tagName)) {
          continue;
        }
        if (child.getClientRects().length === 0) continue;
        out.push({
          selector: buildSelector(child),
          cid: child.getAttribute("data-cid") || void 0,
          label: formatLayerLabel(child),
          kind: classifyNodeKind(child),
          depth
        });
      }
      return out;
    }
    function buildSelectedPayload(el) {
      const r = el.getBoundingClientRect();
      const st = window.getComputedStyle(el);
      const chain = [];
      let cur = el;
      while (cur && cur !== document.documentElement && chain.length < 6) {
        if (cur !== document.body) chain.unshift(cur);
        cur = cur.parentElement;
      }
      const ancestors = chain.map((node, idx) => ({
        selector: buildSelector(node),
        cid: node.getAttribute("data-cid") || void 0,
        label: formatLayerLabel(node),
        kind: classifyNodeKind(node),
        depth: idx
      }));
      const isTextEditable = ["H1", "H2", "H3", "H4", "H5", "P", "SPAN", "BUTTON", "A", "LI", "LABEL"].includes(
        el.tagName
      ) && el.children.length <= 2;
      const cleanHtml = el.outerHTML.replace(/\sdata-cid="[^"]*"/g, "").replace(/\sdata-db-[a-z-]+="[^"]*"/g, "").slice(0, 1600);
      const sel = buildSelector(el);
      const cssLines = [
        `${sel} {`,
        `  display: ${st.display};`,
        `  font-family: ${st.fontFamily.split(",")[0]};`,
        `  font-size: ${st.fontSize};`,
        `  font-weight: ${st.fontWeight};`,
        `  line-height: ${st.lineHeight};`,
        `  letter-spacing: ${st.letterSpacing};`,
        `  color: ${rgbToHex(st.color)};`,
        st.backgroundColor !== "rgba(0, 0, 0, 0)" ? `  background-color: ${st.backgroundColor};` : "",
        st.padding !== "0px" ? `  padding: ${st.padding};` : "",
        st.margin !== "0px" ? `  margin: ${st.margin};` : "",
        st.gap && st.gap !== "normal" ? `  gap: ${st.gap};` : "",
        st.borderRadius !== "0px" ? `  border-radius: ${st.borderRadius};` : "",
        `}`
      ].filter(Boolean);
      return {
        variantId,
        device,
        selector: sel,
        cid: el.getAttribute("data-cid") || void 0,
        tagName: formatTagBadge(el),
        textSnippet: (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 90),
        isTextEditable,
        rectPx: {
          x: Math.round(r.left),
          y: Math.round(r.top + window.scrollY),
          w: Math.round(r.width),
          h: Math.round(r.height)
        },
        ancestors,
        children: buildChildNodes(el, chain.length),
        tweakNames: tweakNamesForElement(el),
        computed: {
          fontFamily: st.fontFamily.split(",")[0].replace(/['"]/g, "").trim(),
          fontWeight: st.fontWeight,
          fontSize: st.fontSize,
          lineHeight: st.lineHeight,
          letterSpacing: st.letterSpacing,
          color: st.color,
          colorHex: rgbToHex(st.color),
          textAlign: st.textAlign,
          width: `${Math.round(r.width)}px`,
          height: `${Math.round(r.height)}px`,
          position: st.position,
          display: st.display,
          gap: st.gap === "normal" ? "0px" : st.gap,
          paddingTop: st.paddingTop,
          paddingRight: st.paddingRight,
          paddingBottom: st.paddingBottom,
          paddingLeft: st.paddingLeft,
          marginTop: st.marginTop,
          marginRight: st.marginRight,
          marginBottom: st.marginBottom,
          marginLeft: st.marginLeft,
          backgroundColor: st.backgroundColor,
          backgroundHex: rgbToHex(st.backgroundColor),
          borderRadius: st.borderRadius,
          opacity: st.opacity
        },
        outerHtmlSnippet: cleanHtml,
        cssSnippet: cssLines.join("\n"),
        rootTokens: extractRootTokens(),
        image: describeImage(el, st)
      };
    }
    function describeImage(el, st) {
      if (el instanceof HTMLImageElement) {
        return { kind: "img", src: el.currentSrc || el.src, fit: st.objectFit || "fill" };
      }
      const bg = st.backgroundImage || "";
      if (bg.includes("url(")) {
        const m = bg.match(/url\(\s*(['"]?)(.*?)\1\s*\)/);
        if (m && m[2]) {
          let abs = m[2];
          try {
            abs = new URL(m[2], window.location.href).href;
          } catch {
          }
          return { kind: "bg", src: abs, fit: st.backgroundSize || "auto" };
        }
      }
      return void 0;
    }
    function updateBoxPosition(box, label, el) {
      const r = el.getBoundingClientRect();
      box.style.display = "block";
      box.style.left = `${Math.round(r.left)}px`;
      box.style.top = `${Math.round(r.top)}px`;
      box.style.width = `${Math.round(r.width)}px`;
      box.style.height = `${Math.round(r.height)}px`;
      label.style.top = r.top < 24 ? "2px" : "-22px";
      label.textContent = `${formatLayerLabel(el)} \xB7 ${Math.round(r.width)} \xD7 ${Math.round(r.height)}`;
    }
    function selectElement(el) {
      selectedEl = el;
      if (!el) {
        selectBox.style.display = "none";
        return;
      }
      updateBoxPosition(selectBox, selectLabel, el);
      window.parent.postMessage(
        {
          source: "design-board-frame",
          type: "element-selected",
          payload: buildSelectedPayload(el)
        },
        "*"
      );
    }
    function readTranslatePx(el) {
      const raw = window.getComputedStyle(el).translate;
      if (!raw || raw === "none") return [0, 0];
      const parts = raw.trim().split(/\s+/);
      if (parts.slice(0, 2).some((p) => !/^-?[\d.]+px$/.test(p))) return null;
      return [parseFloat(parts[0]) || 0, parseFloat(parts[1] || "0") || 0];
    }
    function moveBlockReason(el) {
      const st = window.getComputedStyle(el);
      const replaced = ["IMG", "SVG", "VIDEO", "CANVAS", "IFRAME", "INPUT", "SELECT", "TEXTAREA", "BUTTON"];
      if (st.display === "inline" && !replaced.includes(el.tagName.toUpperCase())) return "inline";
      if (!readTranslatePx(el)) return "percent";
      return null;
    }
    function nudgeSelected(dx, dy) {
      if (!selectedEl || editingEl || mode !== "select" || !selectedEl.isConnected) return false;
      if (selectedEl === document.body || selectedEl === document.documentElement) return false;
      const blocked = moveBlockReason(selectedEl);
      const cur = readTranslatePx(selectedEl);
      if (blocked || !cur) {
        window.parent.postMessage(
          { source: "design-board-frame", type: "nudge-blocked", variantId, device, reason: blocked || "percent" },
          "*"
        );
        return true;
      }
      const nx = Math.round(cur[0] + dx);
      const ny = Math.round(cur[1] + dy);
      const value = nx === 0 && ny === 0 ? "0px 0px" : `${nx}px ${ny}px`;
      selectedEl.style.setProperty("translate", value, "important");
      updateBoxPosition(selectBox, selectLabel, selectedEl);
      if (tweakShown) drawTweakVeil();
      window.parent.postMessage(
        {
          source: "design-board-frame",
          type: "element-nudged",
          variantId,
          device,
          selector: buildSelector(selectedEl),
          cid: selectedEl.getAttribute("data-cid") || void 0,
          tagName: formatTagBadge(selectedEl),
          value,
          x: nx,
          y: ny
        },
        "*"
      );
      return true;
    }
    function pickTextElement(clientX, clientY) {
      const textNodes = document.querySelectorAll(
        "h1, h2, h3, h4, h5, h6, p, span, button, a, li, label, blockquote, strong, em, [data-cid]"
      );
      let best = null;
      let bestArea = Infinity;
      for (let i = 0; i < textNodes.length; i++) {
        const el = textNodes[i];
        if (isIgnoredNode(el)) continue;
        if (el.getAttribute("aria-hidden") === "true") continue;
        const txt = (el.innerText || "").trim();
        if (!txt) continue;
        const st = window.getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) < 0.08) {
          continue;
        }
        const r = el.getBoundingClientRect();
        if (r.width < 6 || r.height < 6) continue;
        if (clientX >= r.left - 4 && clientX <= r.right + 4 && clientY >= r.top - 4 && clientY <= r.bottom + 4) {
          const childBlockPenalty = el.children.length > 4 ? 10 : 1;
          const score = r.width * r.height * childBlockPenalty;
          if (score < bestArea) {
            bestArea = score;
            best = el;
          }
        }
      }
      return best;
    }
    function sanitizeInlineHtml(rawHtml) {
      return rawHtml.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\scontenteditable="[^"]*"/gi, "").replace(/\sspellcheck="[^"]*"/gi, "").replace(/\sdata-db-[a-z-]+="[^"]*"/gi, "").replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "").trim();
    }
    function startInlineTextEdit(el) {
      if (editingEl === el) return;
      if (editingEl) finishInlineTextEdit();
      editingEl = el;
      const origText = el.innerText;
      const origHtml = sanitizeInlineHtml(el.innerHTML);
      const childSvgs = Array.from(el.querySelectorAll("svg"));
      childSvgs.forEach((svg) => svg.setAttribute("contenteditable", "false"));
      el.setAttribute("contenteditable", "true");
      el.setAttribute("spellcheck", "false");
      el.setAttribute("data-db-editing", "1");
      hoverBox.style.display = "none";
      selectBox.style.display = "none";
      window.focus();
      el.focus();
      try {
        const sel = window.getSelection();
        if (sel) {
          const range = document.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      } catch {
      }
      const onKeyDown = (ev) => {
        if (ev.key === "Enter" && !ev.shiftKey) {
          ev.preventDefault();
          el.blur();
        } else if (ev.key === "Escape") {
          el.innerHTML = origHtml;
          el.blur();
        }
      };
      const onBlur = () => {
        editingFinish = null;
        el.removeEventListener("keydown", onKeyDown);
        el.removeEventListener("blur", onBlur);
        childSvgs.forEach((svg) => svg.removeAttribute("contenteditable"));
        el.removeAttribute("contenteditable");
        el.removeAttribute("data-db-editing");
        editingEl = null;
        const newText = el.innerText.trim();
        const newHtml = sanitizeInlineHtml(el.innerHTML);
        if (newHtml !== origHtml || newText !== origText.trim()) {
          window.parent.postMessage(
            {
              source: "design-board-frame",
              type: "text-edited",
              variantId,
              device,
              selector: buildSelector(el),
              cid: el.getAttribute("data-cid") || void 0,
              tagName: formatTagBadge(el),
              newText,
              newHtml
            },
            "*"
          );
        }
        selectElement(el);
      };
      el.addEventListener("keydown", onKeyDown);
      el.addEventListener("blur", onBlur);
      editingFinish = onBlur;
    }
    function finishInlineTextEdit() {
      if (!editingEl) return;
      editingEl.blur();
      if (editingEl && editingFinish) editingFinish();
    }
    function pickBestElement(clientX, clientY) {
      const candidates = document.querySelectorAll(
        "h1, h2, h3, h4, h5, p, span, button, a, input, label, nav, header, footer, article, section, [data-cid], img, video, canvas, div"
      );
      let bestOverlay = null;
      let bestArea = Infinity;
      for (let i = 0; i < candidates.length; i++) {
        const el = candidates[i];
        if (isIgnoredNode(el)) continue;
        if (el.getAttribute("aria-hidden") === "true") continue;
        const st = window.getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) < 0.08) {
          continue;
        }
        const r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8) continue;
        if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
          const area = r.width * r.height;
          if (area <= bestArea) {
            bestArea = area;
            bestOverlay = el;
          }
        }
      }
      if (bestOverlay && bestArea < window.innerWidth * window.innerHeight * 0.85) {
        return bestOverlay;
      }
      const raw = document.elementFromPoint(clientX, clientY);
      if (raw instanceof HTMLElement && !isIgnoredNode(raw)) return raw;
      return bestOverlay || document.body;
    }
    if (!isSnapshotOnly) {
      let onElDragMove2 = function(ev) {
        const d = elDrag;
        if (!d || ev.pointerId !== d.pointerId) return;
        let dx = ev.clientX - d.startX;
        let dy = ev.clientY - d.startY;
        if (!d.active) {
          if (Math.hypot(dx, dy) <= 4) return;
          if (d.blocked) {
            window.parent.postMessage(
              { source: "design-board-frame", type: "nudge-blocked", variantId, device, reason: d.blocked },
              "*"
            );
            endElementDrag(false);
            return;
          }
          d.active = true;
          hoverBox.style.display = "none";
          try {
            d.captureTarget.setPointerCapture(d.pointerId);
          } catch {
          }
        }
        ev.preventDefault();
        if (ev.shiftKey) {
          if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        const nx = Math.round(d.baseX + dx);
        const ny = Math.round(d.baseY + dy);
        d.value = nx === 0 && ny === 0 ? "0px 0px" : `${nx}px ${ny}px`;
        d.el.style.setProperty("translate", d.value, "important");
        updateBoxPosition(selectBox, selectLabel, d.el);
        if (tweakShown) drawTweakVeil();
      }, onElDragUp2 = function(ev) {
        if (!elDrag || ev.pointerId !== elDrag.pointerId) return;
        isolateSiteEvent(ev);
        endElementDrag(true);
      }, onElDragCancel2 = function() {
        endElementDrag(false);
      };
      var onElDragMove = onElDragMove2, onElDragUp = onElDragUp2, onElDragCancel = onElDragCancel2;
      window.addEventListener(
        "pointermove",
        (e) => {
          if (editingEl || mode === "play" || mode === "hand") {
            hoverBox.style.display = "none";
            return;
          }
          const target = pickBestElement(e.clientX, e.clientY);
          postTweakHover(target);
          if (!target || target === selectedEl) {
            hoverBox.style.display = "none";
            return;
          }
          updateBoxPosition(hoverBox, hoverLabel, target);
        },
        { passive: true }
      );
      window.addEventListener(
        "pointerleave",
        () => {
          hoverBox.style.display = "none";
          postTweakHover(null);
        },
        { passive: true }
      );
      window.addEventListener(
        "resize",
        () => {
          if (tweakShown) drawTweakVeil();
        },
        { passive: true }
      );
      window.addEventListener(
        "scroll",
        () => {
          hoverBox.style.display = "none";
          if (selectedEl && mode === "select") {
            updateBoxPosition(selectBox, selectLabel, selectedEl);
          }
          if (tweakShown) drawTweakVeil();
          window.parent.postMessage(
            {
              source: "design-board-frame",
              type: "frame-scroll",
              variantId,
              device,
              scrollY: Math.round(window.scrollY)
            },
            "*"
          );
        },
        { passive: true }
      );
      let elDrag = null;
      const endElementDrag = (commit) => {
        const d = elDrag;
        elDrag = null;
        window.removeEventListener("pointermove", onElDragMove2, true);
        window.removeEventListener("pointerup", onElDragUp2, true);
        window.removeEventListener("pointercancel", onElDragCancel2, true);
        window.removeEventListener("blur", onElDragCancel2);
        if (!d) return;
        try {
          if (d.captureTarget.hasPointerCapture(d.pointerId)) d.captureTarget.releasePointerCapture(d.pointerId);
        } catch {
        }
        if (!d.active) return;
        justDragged = true;
        window.setTimeout(() => {
          justDragged = false;
        }, 0);
        if (!commit) {
          if (d.origValue) d.el.style.setProperty("translate", d.origValue, d.origPriority);
          else d.el.style.removeProperty("translate");
          if (d.el === selectedEl) updateBoxPosition(selectBox, selectLabel, d.el);
          if (tweakShown) drawTweakVeil();
          return;
        }
        window.parent.postMessage(
          {
            source: "design-board-frame",
            type: "element-dragged",
            variantId,
            device,
            selector: buildSelector(d.el),
            cid: d.el.getAttribute("data-cid") || void 0,
            tagName: formatTagBadge(d.el),
            value: d.value
          },
          "*"
        );
        if (d.el === selectedEl) selectElement(d.el);
      };
      const startElementDrag = (e) => {
        if (mode !== "select" || editingEl || e.button !== 0 || !selectedEl || !selectedEl.isConnected) return;
        if (selectedEl === document.body || selectedEl === document.documentElement) return;
        if (!(e.target instanceof Node) || !selectedEl.contains(e.target)) return;
        const base = readTranslatePx(selectedEl) || [0, 0];
        elDrag = {
          el: selectedEl,
          pointerId: e.pointerId,
          captureTarget: e.target instanceof Element ? e.target : selectedEl,
          startX: e.clientX,
          startY: e.clientY,
          baseX: base[0],
          baseY: base[1],
          origValue: selectedEl.style.getPropertyValue("translate"),
          origPriority: selectedEl.style.getPropertyPriority("translate"),
          blocked: moveBlockReason(selectedEl),
          active: false,
          value: ""
        };
        window.addEventListener("pointermove", onElDragMove2, true);
        window.addEventListener("pointerup", onElDragUp2, true);
        window.addEventListener("pointercancel", onElDragCancel2, true);
        window.addEventListener("blur", onElDragCancel2);
      };
      const ISOLATED_EVENTS = [
        "pointerdown",
        "mousedown",
        "pointerup",
        "mouseup",
        "touchstart",
        "auxclick",
        "submit"
      ];
      ISOLATED_EVENTS.forEach((type) => {
        window.addEventListener(
          type,
          (e) => {
            if (mode === "play" || mode === "hand") return;
            if (type === "pointerup" && elDrag) {
              onElDragUp2(e);
              return;
            }
            const isDown = type === "pointerdown" || type === "mousedown" || type === "touchstart";
            if (editingEl) {
              if (e.target instanceof Node && editingEl.contains(e.target)) {
                e.stopPropagation();
                e.stopImmediatePropagation();
                return;
              }
              if (isDown) finishInlineTextEdit();
            }
            if (type === "touchstart") {
              e.stopPropagation();
              e.stopImmediatePropagation();
            } else {
              isolateSiteEvent(e);
            }
            if (isDown) {
              try {
                window.focus();
              } catch {
              }
            }
            if (type === "pointerdown") startElementDrag(e);
          },
          { capture: true, passive: false }
        );
      });
      window.addEventListener(
        "click",
        (e) => {
          if (mode === "play" || mode === "hand") return;
          if (editingEl) {
            if (e.target instanceof Node && editingEl.contains(e.target)) {
              e.stopPropagation();
              e.stopImmediatePropagation();
            } else {
              isolateSiteEvent(e);
            }
            return;
          }
          isolateSiteEvent(e);
          if (justDragged) {
            justDragged = false;
            return;
          }
          const target = pickBestElement(e.clientX, e.clientY);
          if (!target) return;
          if (mode === "text") {
            const txtTarget = pickTextElement(e.clientX, e.clientY) || target;
            startInlineTextEdit(txtTarget);
            return;
          }
          if (mode === "select") {
            selectElement(target);
            return;
          }
          if (mode === "comment") {
            const r = target.getBoundingClientRect();
            const rawText = (target.innerText || target.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
            window.parent.postMessage(
              {
                source: "design-board-frame",
                type: "element-clicked",
                variantId,
                device,
                selector: buildSelector(target),
                cid: target.getAttribute("data-cid") || void 0,
                tagName: formatTagBadge(target),
                textSnippet: rawText.slice(0, 90),
                xPct: Number((e.clientX / Math.max(1, window.innerWidth) * 100).toFixed(2)),
                yPct: Number((e.clientY / Math.max(1, window.innerHeight) * 100).toFixed(2)),
                scrollY: Math.round(window.scrollY),
                rectPx: {
                  x: Math.round(r.left),
                  y: Math.round(r.top + window.scrollY),
                  w: Math.round(r.width),
                  h: Math.round(r.height)
                }
              },
              "*"
            );
          }
        },
        true
      );
      window.addEventListener(
        "dblclick",
        (e) => {
          if (mode === "play" || mode === "hand") return;
          if (editingEl && e.target instanceof Node && editingEl.contains(e.target)) {
            e.stopPropagation();
            e.stopImmediatePropagation();
            return;
          }
          isolateSiteEvent(e);
          if (mode !== "select") return;
          const target = pickBestElement(e.clientX, e.clientY);
          if (target && ["H1", "H2", "H3", "H4", "H5", "P", "SPAN", "BUTTON", "A", "LI"].includes(target.tagName)) {
            e.preventDefault();
            e.stopPropagation();
            startInlineTextEdit(target);
          }
        },
        true
      );
      window.addEventListener(
        "wheel",
        (e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            const isTrackpadPinch = e.ctrlKey && !e.metaKey && e.deltaMode === 0 && Math.abs(e.deltaY) < 40;
            const zoomFactor = isTrackpadPinch ? Math.exp(-e.deltaY * 0.022) : Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 65e-4);
            window.parent.postMessage(
              {
                source: "design-board-frame",
                type: "frame-pinch-zoom",
                variantId,
                device,
                zoomFactor,
                clientX: e.clientX,
                clientY: e.clientY
              },
              "*"
            );
            return;
          }
          const scroller = document.scrollingElement || document.documentElement;
          if (scroller && scroller.scrollHeight > window.innerHeight + 2) {
            let inner = e.target instanceof HTMLElement ? e.target : null;
            while (inner && inner !== document.body && inner !== document.documentElement) {
              const st = window.getComputedStyle(inner);
              if ((st.overflowY === "auto" || st.overflowY === "scroll") && inner.scrollHeight > inner.clientHeight + 2) {
                return;
              }
              inner = inner.parentElement;
            }
            e.preventDefault();
            window.scrollBy({
              left: e.deltaX,
              top: e.deltaY,
              behavior: "instant"
            });
          }
        },
        { passive: false, capture: true }
      );
      let lastIframeGestureScale = 1;
      window.addEventListener(
        "gesturestart",
        (ev) => {
          ev.preventDefault();
          lastIframeGestureScale = ev.scale || 1;
        },
        { passive: false }
      );
      window.addEventListener(
        "gesturechange",
        (ev) => {
          ev.preventDefault();
          const ge = ev;
          const cur = ge.scale || 1;
          const zoomFactor = cur / Math.max(0.01, lastIframeGestureScale);
          lastIframeGestureScale = cur;
          window.parent.postMessage(
            {
              source: "design-board-frame",
              type: "frame-pinch-zoom",
              variantId,
              device,
              zoomFactor,
              clientX: ge.clientX || 0,
              clientY: ge.clientY || 0
            },
            "*"
          );
        },
        { passive: false }
      );
      window.addEventListener(
        "gestureend",
        (ev) => {
          ev.preventDefault();
        },
        { passive: false }
      );
      window.addEventListener("paste", (ev) => {
        if (editingEl || mode === "play") return;
        const ae = document.activeElement;
        if (ae instanceof HTMLInputElement || ae instanceof HTMLTextAreaElement || ae instanceof HTMLElement && ae.isContentEditable) {
          return;
        }
        const items = Array.from(ev.clipboardData?.items || []);
        const imgItem = items.find((it) => it.kind === "file" && it.type.startsWith("image/"));
        const file = imgItem?.getAsFile();
        if (!file) return;
        ev.preventDefault();
        const reader = new FileReader();
        reader.onload = () => {
          window.parent.postMessage(
            { source: "design-board-frame", type: "paste-image", dataUrl: String(reader.result || ""), name: file.name || "" },
            "*"
          );
        };
        reader.readAsDataURL(file);
      });
      window.addEventListener("keydown", (ev) => {
        if (editingEl) return;
        const ae = document.activeElement;
        if (ae instanceof HTMLInputElement || ae instanceof HTMLTextAreaElement || ae instanceof HTMLSelectElement || ae instanceof HTMLElement && ae.isContentEditable) {
          return;
        }
        const isZ = ev.code === "KeyZ" || ev.key.toLowerCase() === "z";
        if ((ev.metaKey || ev.ctrlKey) && !ev.shiftKey && isZ) {
          ev.preventDefault();
          window.parent.postMessage(
            { source: "design-board-frame", type: "board-undo-shortcut" },
            "*"
          );
          return;
        }
        if (ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey && (ev.code === "Digit1" || ev.key === "!")) {
          ev.preventDefault();
          window.parent.postMessage({ source: "design-board-frame", type: "fit-all" }, "*");
          return;
        }
        if ((ev.metaKey || ev.ctrlKey) && !ev.shiftKey && (ev.code === "Digit0" || ev.key === "0")) {
          ev.preventDefault();
          window.parent.postMessage({ source: "design-board-frame", type: "zoom-100" }, "*");
          return;
        }
        if ((ev.metaKey || ev.ctrlKey) && ev.shiftKey && isZ) {
          ev.preventDefault();
          window.parent.postMessage(
            { source: "design-board-frame", type: "board-redo-shortcut" },
            "*"
          );
          return;
        }
        if (ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey && (ev.code === "KeyG" || ev.key.toLowerCase() === "g")) {
          ev.preventDefault();
          window.parent.postMessage({ source: "design-board-frame", type: "toggle-grid" }, "*");
          return;
        }
        if (!ev.metaKey && !ev.ctrlKey && !ev.altKey && (ev.key === "ArrowLeft" || ev.key === "ArrowRight" || ev.key === "ArrowUp" || ev.key === "ArrowDown")) {
          const step = ev.shiftKey ? 10 : 1;
          const dx = ev.key === "ArrowLeft" ? -step : ev.key === "ArrowRight" ? step : 0;
          const dy = ev.key === "ArrowUp" ? -step : ev.key === "ArrowDown" ? step : 0;
          if (nudgeSelected(dx, dy)) ev.preventDefault();
        }
      });
    }
    function captureFallbackJpeg(w, h, ratio) {
      const out = document.createElement("canvas");
      out.width = Math.max(1, Math.round(w * ratio));
      out.height = Math.max(1, Math.round(h * ratio));
      const ctx = out.getContext("2d");
      if (!ctx) return "";
      ctx.scale(ratio, ratio);
      const bodyBg = window.getComputedStyle(document.body).backgroundColor;
      const htmlBg = window.getComputedStyle(document.documentElement).backgroundColor;
      ctx.fillStyle = bodyBg && bodyBg !== "rgba(0, 0, 0, 0)" ? bodyBg : htmlBg && htmlBg !== "rgba(0, 0, 0, 0)" ? htmlBg : "#f4efe6";
      ctx.fillRect(0, 0, w, h);
      const visuals = document.querySelectorAll("img, canvas");
      visuals.forEach((el) => {
        if (isIgnoredNode(el)) return;
        const st = window.getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) < 0.05) return;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > h) return;
        try {
          ctx.save();
          ctx.globalAlpha = Math.min(1, Math.max(0, parseFloat(st.opacity) || 1));
          if (el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0) {
            ctx.drawImage(el, r.left, r.top, r.width, r.height);
          } else if (el instanceof HTMLCanvasElement && el.width > 0 && el.height > 0) {
            ctx.drawImage(el, r.left, r.top, r.width, r.height);
          }
          ctx.restore();
        } catch {
        }
      });
      const texts = document.querySelectorAll("h1, h2, h3, p, button, a, span");
      texts.forEach((el) => {
        if (isIgnoredNode(el) || el.children.length > 2) return;
        const txt = (el.innerText || "").replace(/\s+/g, " ").trim();
        if (!txt) return;
        const st = window.getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) < 0.1) return;
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > h || r.width < 8) return;
        ctx.save();
        ctx.fillStyle = st.color || "#18181d";
        const fontSize = Math.min(64, Math.max(10, parseFloat(st.fontSize) || 14));
        ctx.font = `${st.fontWeight || "500"} ${fontSize}px -apple-system, sans-serif`;
        ctx.fillText(txt.slice(0, 65), r.left, r.top + fontSize * 0.88, r.width);
        ctx.restore();
      });
      return out.toDataURL("image/jpeg", 0.84);
    }
    let snapshotBusy = false;
    async function captureAndUploadSnapshot() {
      if (snapshotBusy) return;
      snapshotBusy = true;
      const prevHover = hoverBox.style.display;
      const prevSelect = selectBox.style.display;
      const prevScrollX = window.scrollX;
      const prevScrollY = window.scrollY;
      hoverBox.style.display = "none";
      selectBox.style.display = "none";
      if (prevScrollX !== 0 || prevScrollY !== 0) {
        window.scrollTo(0, 0);
      }
      try {
        const w = targetWidth;
        const h = targetHeight;
        const ratio = w <= 500 ? 1 : Math.min(0.75, 1120 / w);
        const runToJpeg = async (skipFonts, timeoutMs) => {
          try {
            const jpegPromise = toJpeg(document.documentElement, {
              quality: 0.85,
              width: w,
              height: h,
              canvasWidth: Math.round(w * ratio),
              canvasHeight: Math.round(h * ratio),
              pixelRatio: ratio,
              skipAutoScale: true,
              skipFonts,
              cacheBust: false,
              filter: (node) => !isIgnoredNode(node)
            });
            const timeoutPromise = new Promise(
              (resolve) => window.setTimeout(() => resolve(""), timeoutMs)
            );
            return await Promise.race([jpegPromise, timeoutPromise]);
          } catch {
            return "";
          }
        };
        let dataUrl = await runToJpeg(false, 2200);
        if (!dataUrl || dataUrl.length < 2800) {
          dataUrl = await runToJpeg(true, 1600);
        }
        if (!dataUrl || dataUrl.length < 2800) {
          dataUrl = captureFallbackJpeg(w, h, ratio);
        }
        if (dataUrl && dataUrl.startsWith("data:image/")) {
          const res = await fetch("/__db/api/save-preview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              projectDir,
              variantId,
              device,
              pageHeight: h,
              dataUrl
            })
          });
          const json = await res.json().catch(() => ({}));
          window.parent.postMessage(
            {
              source: "design-board-frame",
              type: "snapshot-saved",
              variantId,
              device,
              pageHeight: h,
              previewUrl: json.previewUrl || ""
            },
            "*"
          );
        } else {
          window.parent.postMessage(
            {
              source: "design-board-frame",
              type: "snapshot-failed",
              variantId,
              device
            },
            "*"
          );
        }
      } finally {
        if (prevScrollX !== 0 || prevScrollY !== 0) {
          window.scrollTo(prevScrollX, prevScrollY);
        }
        hoverBox.style.display = prevHover;
        selectBox.style.display = prevSelect;
        snapshotBusy = false;
      }
    }
    window.addEventListener("message", (e) => {
      const d = e.data;
      if (!d || d.target !== "design-board-frame") return;
      if (d.type === "set-mode") {
        finishInlineTextEdit();
        mode = d.mode || "select";
        document.documentElement.setAttribute("data-db-mode", mode);
        if (mode === "play" || mode === "hand") {
          hoverBox.style.display = "none";
          selectBox.style.display = "none";
        } else if (selectedEl && mode === "select") {
          updateBoxPosition(selectBox, selectLabel, selectedEl);
        }
      }
      if (d.type === "select-by-selector" && typeof d.selector === "string") {
        try {
          const found = document.querySelector(d.selector);
          if (found) {
            hoverBox.style.display = "none";
            selectElement(found);
          }
        } catch {
        }
      }
      if (d.type === "select-at-point" && typeof d.xPct === "number" && typeof d.yPct === "number") {
        const cx = d.xPct / 100 * window.innerWidth;
        const cy = d.yPct / 100 * window.innerHeight;
        const target = pickBestElement(cx, cy);
        if (target) selectElement(target);
      }
      if (d.type === "edit-text-at-point" && typeof d.xPct === "number" && typeof d.yPct === "number") {
        const cx = d.xPct / 100 * window.innerWidth;
        const cy = d.yPct / 100 * window.innerHeight;
        const target = pickTextElement(cx, cy) || pickBestElement(cx, cy);
        if (target) startInlineTextEdit(target);
      }
      if (d.type === "comment-at-point" && typeof d.xPct === "number" && typeof d.yPct === "number") {
        const cx = d.xPct / 100 * window.innerWidth;
        const cy = d.yPct / 100 * window.innerHeight;
        const target = pickBestElement(cx, cy);
        if (target) {
          const r = target.getBoundingClientRect();
          const rawText = (target.innerText || target.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
          window.parent.postMessage(
            {
              source: "design-board-frame",
              type: "element-clicked",
              variantId,
              device,
              selector: buildSelector(target),
              cid: target.getAttribute("data-cid") || void 0,
              tagName: formatTagBadge(target),
              textSnippet: rawText.slice(0, 90),
              xPct: Number(d.xPct.toFixed(2)),
              yPct: Number(d.yPct.toFixed(2)),
              scrollY: Math.round(window.scrollY),
              rectPx: {
                x: Math.round(r.left),
                y: Math.round(r.top + window.scrollY),
                w: Math.round(r.width),
                h: Math.round(r.height)
              }
            },
            "*"
          );
        }
      }
      if (d.type === "clear-selection") {
        selectElement(null);
      }
      if (d.type === "live-style" && typeof d.selector === "string" && typeof d.prop === "string") {
        try {
          const target = selectedEl && buildSelector(selectedEl) === d.selector ? selectedEl : document.querySelector(d.selector);
          if (target) {
            const cssProp = String(d.prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
            if (String(d.value ?? "").trim() === "") {
              target.style.removeProperty(cssProp);
            } else {
              target.style.setProperty(cssProp, String(d.value), "important");
            }
            if (selectedEl === target) {
              updateBoxPosition(selectBox, selectLabel, target);
              window.parent.postMessage(
                {
                  source: "design-board-frame",
                  type: "element-selected",
                  payload: buildSelectedPayload(target)
                },
                "*"
              );
            }
          }
        } catch {
        }
      }
      if (d.type === "live-token" && typeof d.tokenName === "string") {
        const name = String(d.tokenName);
        const val = String(d.tokenValue ?? "").trim();
        if (!val) {
          document.documentElement.style.removeProperty(name);
        } else {
          document.documentElement.style.setProperty(name, val);
        }
        window.parent.postMessage(
          {
            source: "design-board-frame",
            type: "root-tokens",
            variantId,
            device,
            rootTokens: extractRootTokens()
          },
          "*"
        );
      }
      if (d.type === "request-tokens") {
        window.parent.postMessage(
          {
            source: "design-board-frame",
            type: "root-tokens",
            variantId,
            device,
            rootTokens: extractRootTokens()
          },
          "*"
        );
      }
      if (d.type === "capture-now") {
        void captureAndUploadSnapshot();
      }
      if (d.type === "live-style" || d.type === "live-token") {
        invalidateVarIndex();
        if (tweakShown) drawTweakVeil();
      }
      if (d.type === "tweak-scan" && Array.isArray(d.names)) {
        tweakScanNames = d.names.filter(
          (n) => typeof n === "string" && n.startsWith("--")
        );
        lastTweakHoverKey = "";
        if (tweakScanNames.length > 0) {
          invalidateVarIndex();
          postTweakCounts();
          postSelectionTweaks();
        } else if (tweakShown) {
          tweakShown = null;
          drawTweakVeil();
        }
      }
      if (d.type === "tweak-show") {
        tweakShown = typeof d.name === "string" && d.name.startsWith("--") ? d.name : null;
        drawTweakVeil();
      }
      if (d.type === "highlight-by-selector") {
        if (typeof d.selector === "string" && d.selector) {
          try {
            const found = document.querySelector(d.selector);
            if (found && found !== selectedEl) updateBoxPosition(hoverBox, hoverLabel, found);
            else hoverBox.style.display = "none";
          } catch {
            hoverBox.style.display = "none";
          }
        } else {
          hoverBox.style.display = "none";
        }
      }
      if (d.type === "nudge" && typeof d.dx === "number" && typeof d.dy === "number") {
        nudgeSelected(d.dx, d.dy);
      }
      if (d.type === "live-image" && typeof d.selector === "string" && typeof d.src === "string") {
        try {
          const target = selectedEl && buildSelector(selectedEl) === d.selector ? selectedEl : document.querySelector(d.selector);
          if (target) {
            applyImageToElement(target, d.kind === "bg" ? "bg" : "img", d.src);
            const resend = () => {
              if (selectedEl === target) selectElement(target);
            };
            if (target instanceof HTMLImageElement && !target.complete) {
              target.addEventListener("load", resend, { once: true });
            } else {
              window.setTimeout(resend, 60);
            }
          }
        } catch {
        }
      }
    });
    const runInitialCapture = () => {
      if (isExport) return;
      const waitMs = isSnapshotOnly ? 800 : 850;
      const fontsReady = document.fonts ? document.fonts.ready.catch(() => void 0) : Promise.resolve();
      void fontsReady.then(() => {
        window.setTimeout(() => {
          window.parent.postMessage(
            {
              source: "design-board-frame",
              type: "root-tokens",
              variantId,
              device,
              rootTokens: extractRootTokens()
            },
            "*"
          );
          void captureAndUploadSnapshot();
        }, waitMs);
      });
    };
    if (document.readyState === "complete") {
      runInitialCapture();
    } else {
      window.addEventListener("load", runInitialCapture, { once: true });
    }
    window.parent.postMessage(
      {
        source: "design-board-frame",
        type: "ready",
        variantId,
        device
      },
      "*"
    );
  })();
})();
