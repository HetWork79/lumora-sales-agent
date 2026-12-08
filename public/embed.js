// Lumora chat widget loader. Add one line to any website:
//   <script src="https://YOUR-SERVER/embed.js" async></script>
// It adds a chat bubble in the corner that opens the chat in an iframe.
(function () {
  if (window.__lumoraChat) return;
  window.__lumoraChat = true;
  var script = document.currentScript;
  var origin = script ? new URL(script.src).origin : location.origin;
  var brand = "#5b3df5";

  var css = document.createElement("style");
  css.textContent =
    "#lumora-bubble{position:fixed;right:24px;bottom:24px;width:62px;height:62px;border-radius:50%;border:0;cursor:pointer;z-index:2147483646;" +
    "background:linear-gradient(135deg," + brand + ",#8a5cff);color:#fff;box-shadow:0 10px 30px rgba(91,61,245,.45);font-size:26px;transition:transform .2s}" +
    "#lumora-bubble:hover{transform:scale(1.06)}" +
    "#lumora-teaser{position:fixed;right:96px;bottom:36px;background:#fff;color:#14112b;font:14px -apple-system,Segoe UI,sans-serif;padding:10px 14px;border-radius:14px;" +
    "box-shadow:0 8px 24px rgba(20,17,43,.15);z-index:2147483646;max-width:240px;cursor:pointer;animation:lumoraIn .4s ease-out}" +
    "@keyframes lumoraIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}" +
    "#lumora-frame{position:fixed;right:24px;bottom:100px;width:400px;height:640px;max-height:calc(100vh - 120px);border:0;border-radius:20px;" +
    "box-shadow:0 20px 60px rgba(20,17,43,.25);z-index:2147483647;background:#fff;display:none}" +
    "@media (max-width:520px){#lumora-frame{right:0;bottom:0;width:100%;height:100%;max-height:none;border-radius:0}}";
  document.head.appendChild(css);

  var bubble = document.createElement("button");
  bubble.id = "lumora-bubble";
  bubble.setAttribute("aria-label", "Chat with Lumora Connect");
  bubble.textContent = "💬";
  var teaser = document.createElement("div");
  teaser.id = "lumora-teaser";
  teaser.textContent = "👋 Want me to find you a better deal? I'll do the math.";
  var frame = document.createElement("iframe");
  frame.id = "lumora-frame";
  frame.title = "Lumora Connect chat";
  var loaded = false;

  function toggle(open) {
    if (open && !loaded) { frame.src = origin + "/widget.html?channel=web&embedded=1"; loaded = true; }
    frame.style.display = open ? "block" : "none";
    bubble.textContent = open ? "×" : "💬";
    teaser.remove();
  }
  bubble.onclick = function () { toggle(frame.style.display !== "block"); };
  teaser.onclick = function () { toggle(true); };
  window.addEventListener("message", function (e) { if (e.data && e.data.lumora === "close") toggle(false); });

  document.body.appendChild(frame);
  document.body.appendChild(bubble);
  setTimeout(function () { if (frame.style.display !== "block") document.body.appendChild(teaser); }, 2500);
})();
