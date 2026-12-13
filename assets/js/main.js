// Gearshift Robotics — small, dependency-free site script.
(function () {
  "use strict";
  var root = document.documentElement;
  root.classList.add("js");

  // ---- theme toggle (remembers choice when storage is available) ----
  var toggle = document.querySelector(".theme-toggle");
  function setLabel() {
    if (!toggle) return;
    var dark = root.getAttribute("data-theme") === "dark";
    toggle.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  }
  setLabel();
  if (toggle) {
    toggle.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      try { localStorage.setItem("gs-theme", next); } catch (e) {}
      setLabel();
    });
  }

  // ---- mobile navigation ----
  var navBtn = document.querySelector(".nav-toggle");
  var nav = document.getElementById("site-nav");
  function closeNav() {
    if (!nav || !navBtn) return;
    nav.classList.remove("is-open");
    navBtn.setAttribute("aria-expanded", "false");
    navBtn.setAttribute("aria-label", "Open menu");
  }
  if (navBtn && nav) {
    navBtn.addEventListener("click", function () {
      var open = !nav.classList.contains("is-open");
      nav.classList.toggle("is-open", open);
      navBtn.setAttribute("aria-expanded", String(open));
      navBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    });
    nav.addEventListener("click", function (e) { if (e.target.closest("a")) closeNav(); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("is-open")) { closeNav(); navBtn.focus(); }
    });
    window.matchMedia("(min-width: 1101px)").addEventListener("change", function (m) { if (m.matches) closeNav(); });
  }

  // ---- subtle scroll reveal ----
  var reveals = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("is-visible"); io.unobserve(en.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add("is-visible"); });
  }

  // ---- gallery lightbox ----
  var box = document.querySelector(".lightbox");
  if (box && typeof box.showModal === "function") {
    var bImg = box.querySelector("img");
    var bCap = box.querySelector("figcaption");
    var lastBtn = null;
    document.addEventListener("click", function (e) {
      var btn = e.target.closest(".gallery-btn");
      if (!btn) return;
      lastBtn = btn;
      var thumb = btn.querySelector("img");
      bImg.src = btn.getAttribute("data-full");
      bImg.alt = thumb ? thumb.alt : "";
      bCap.textContent = btn.getAttribute("data-caption") || "";
      bCap.hidden = !bCap.textContent;
      box.showModal();
    });
    box.querySelector(".lightbox-close").addEventListener("click", function () { box.close(); });
    box.addEventListener("click", function (e) { if (e.target === box) box.close(); });
    box.addEventListener("close", function () { bImg.removeAttribute("src"); if (lastBtn) lastBtn.focus(); });
  }

  // ---- contact form ----
  var form = document.querySelector(".contact-form");
  if (form) {
    var status = form.querySelector(".form-status");
    var submit = form.querySelector('button[type="submit"]');
    var rules = {
      name: function (v) { return v ? "" : "Please enter your name."; },
      email: function (v) {
        if (!v) return "Please enter your email address.";
        return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? "" : "Please enter a valid email address, like name@example.com.";
      },
      subject: function (v) { return v ? "" : "Please add a subject."; },
      message: function (v) {
        if (!v) return "Please write a message.";
        return v.length < 10 ? "Your message is a little short. Please add a few more details." : "";
      }
    };
    function check(input) {
      var rule = rules[input.name];
      if (!rule) return true;
      var msg = rule(input.value.trim());
      var err = document.getElementById(input.id + "-err");
      if (err) err.textContent = msg;
      if (msg) {
        input.setAttribute("aria-invalid", "true");
        if (err) input.setAttribute("aria-describedby", err.id);
      } else {
        input.removeAttribute("aria-invalid");
        input.removeAttribute("aria-describedby");
      }
      return !msg;
    }
    Object.keys(rules).forEach(function (name) {
      var input = form.elements[name];
      if (!input) return;
      input.addEventListener("input", function () { if (input.getAttribute("aria-invalid")) check(input); });
    });

    // "Ask about joining" buttons pre-fill the subject line.
    document.querySelectorAll("[data-prefill-subject]").forEach(function (a) {
      a.addEventListener("click", function () {
        var subj = form.elements.subject;
        if (subj && !subj.value) subj.value = a.getAttribute("data-prefill-subject");
        setTimeout(function () { form.elements.name && form.elements.name.focus(); }, 300);
      });
    });

    var lastSent = 0;
    function setStatus(kind, text, fallback) {
      status.className = "form-status" + (kind ? " is-" + kind : "");
      status.textContent = text || "";
      if (fallback) {
        var a = document.createElement("a");
        a.href = fallback;
        a.className = "status-link";
        a.textContent = "Email us instead (your message is filled in)";
        status.appendChild(document.createElement("br"));
        status.appendChild(a);
      }
    }
    function mailtoFor(d) {
      var to = form.getAttribute("data-email");
      if (!to) return "";
      return "mailto:" + to + "?subject=" + encodeURIComponent(d.subject || "Message from the website") +
        "&body=" + encodeURIComponent((d.message || "") + "\n\n— " + (d.name || "") + " (" + (d.email || "") + ")");
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      setStatus("", "");
      var firstBad = null;
      Object.keys(rules).forEach(function (name) {
        var input = form.elements[name];
        if (input && !check(input) && !firstBad) firstBad = input;
      });
      if (firstBad) {
        setStatus("error", "Please fix the highlighted fields.");
        firstBad.focus();
        return;
      }
      if (form.elements.botcheck && form.elements.botcheck.value) return; // a spam bot filled the hidden field
      var d = {
        name: form.elements.name.value.trim(),
        email: form.elements.email.value.trim(),
        subject: form.elements.subject.value.trim(),
        message: form.elements.message.value.trim()
      };
      if (Date.now() - lastSent < 30000) {
        setStatus("error", "You just sent a message. Please wait a moment before sending another.");
        return;
      }
      var team = form.getAttribute("data-team") || "Website";
      var key = form.getAttribute("data-web3forms-key");
      var endpoint = form.getAttribute("data-endpoint");
      var req;
      if (key) {
        req = { url: "https://api.web3forms.com/submit", body: {
          access_key: key, name: d.name, email: d.email, replyto: d.email,
          subject: team + " website: " + d.subject, message: d.message, from_name: team + " website" } };
      } else if (endpoint) {
        req = { url: endpoint, body: { name: d.name, email: d.email, subject: d.subject, message: d.message,
          _subject: team + " website: " + d.subject, _replyto: d.email, _template: "table", _captcha: "false" } };
      } else {
        setStatus("error", "The contact form isn't connected yet.", mailtoFor(d));
        return;
      }
      submit.disabled = true;
      submit.textContent = "Sending…";
      fetch(req.url, { method: "POST", body: JSON.stringify(req.body), headers: { "Content-Type": "application/json", Accept: "application/json" } })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (body) { return { ok: res.ok, body: body || {} }; });
        })
        .then(function (r) {
          var ok = r.ok && r.body.success !== false && r.body.success !== "false";
          if (!ok) {
            var msg = String(r.body.message || r.body.error || "");
            var err = new Error(msg || "Request failed");
            err.activation = /activat/i.test(msg);
            throw err;
          }
          lastSent = Date.now();
          form.reset();
          setStatus("success", form.getAttribute("data-success"));
        })
        .catch(function (err) {
          var text = err && err.activation
            ? "Our contact form is waiting to be activated, so your message wasn't sent yet."
            : "Sorry, your message couldn't be sent" + (err && err.message && err.message !== "Request failed" && err.message !== "Failed to fetch" ? " (" + err.message + ")" : "") + ".";
          setStatus("error", text, mailtoFor(d));
        })
        .finally(function () {
          submit.disabled = false;
          submit.textContent = "Send message";
        });
    });
  }
})();
