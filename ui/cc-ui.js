/*
 * 彩虹市网页的公共小件：自制弹窗 + 自制下拉。
 *
 * 为什么不用原生的：`alert` / `confirm` 会卡住整个渲染线程、样式完全不可控、在移动端还容易被拦截；
 * 原生 `<select>` 的展开列表在手机上是一整块系统选择器，和门户的深色主题完全不是一路。
 * 所以这里统一给一套：样式跟着 `--accent` 之类的门户变量走，键盘也能用。
 *
 * 用法（页面里加 <script src="/assets/cc-ui.js">，或把本文件整段内联——内联时注意本文件里不能出现闭合的 script 标签）：
 *   await ccUI.alert('服务器未配置游戏接口，请联系服务器管理员解决');
 *   if (!(await ccUI.confirm('确定继续？'))) return;
 *   页面里所有 <select> 会自动换成自制下拉（含之后动态插入的），原生元素仍在，
 *   `.value` / `change` 事件都照旧可用，只是被藏起来了。
 *
 * 这个文件有两份：网页端仓库的 ui/cc-ui.js 是母本，模组端线路图的 tool/index.html 与
 * examples/index.html 内联的是同一份，改的时候两处一起改（文件末尾有版本号）。
 */
(function () {
  'use strict';
  if (window.ccUI) { return; }
  var VERSION = '1';

  /* ------------------------------- 样式 ------------------------------ */
  // 配色只认「页面自己声明的主题」，不去继承页面的 --text 之类的正文色（那些色常常是给浅色正文用的）：
  //   <html data-cc-theme="light"> 或 <html data-theme="light"> → 浅色；data-theme="dark" → 深色；都没有 → 深色兜底。
  var LIGHT_SEL = 'html[data-cc-theme="light"],html[data-theme="light"]';
  var CSS = ''
    + '.ccui-mask{position:fixed;inset:0;background:rgba(6,9,16,.55);backdrop-filter:blur(3px);'
    + 'display:flex;align-items:center;justify-content:center;padding:18px;z-index:2147483000;opacity:0;transition:opacity .12s}'
    + '.ccui-mask.on{opacity:1}'
    + '.ccui-box{width:min(460px,100%);background:#151a25;color:#e9eef8;'
    + 'border:1px solid rgba(255,255,255,.1);border-radius:16px;box-shadow:0 24px 64px rgba(0,0,0,.5);'
    + 'padding:18px 18px 14px;font:14px/1.6 system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}'
    + '.ccui-box h3{margin:0 0 8px;font-size:15px;font-weight:700;color:inherit}'
    + '.ccui-box p{margin:0 0 14px;color:#bcc7d9;white-space:pre-wrap;word-break:break-word}'
    + '.ccui-acts{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}'
    + '.ccui-btn{appearance:none;width:auto;margin:0;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);'
    + 'color:inherit;border-radius:10px;padding:8px 16px;font:inherit;font-weight:600;cursor:pointer;box-sizing:border-box}'
    + '.ccui-btn:hover{background:rgba(255,255,255,.13)}'
    + '.ccui-btn.primary{background:var(--accent,#5b9cff);border-color:transparent;color:#08111f}'
    + '.ccui-btn.danger{background:#e2564d;border-color:transparent;color:#fff}'
    + '.ccui-btn:focus-visible{outline:2px solid var(--accent,#5b9cff);outline-offset:2px}'
    // 自制下拉
    + '.ccui-wrap{position:relative;display:inline-block;max-width:100%;vertical-align:middle}'
    + '.ccui-sel{position:relative;display:inline-flex;align-items:center;gap:6px;min-height:30px;box-sizing:border-box;'
    + 'min-width:60px;max-width:100%;padding:4px 26px 4px 9px;border-radius:9px;cursor:pointer;'
    + 'border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:inherit;'
    + 'font:inherit;line-height:1.3;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.ccui-sel:hover{background:rgba(255,255,255,.12)}'
    + '.ccui-sel:focus-visible{outline:2px solid var(--accent,#5b9cff);outline-offset:1px}'
    + '.ccui-sel[aria-disabled="true"]{opacity:.5;cursor:not-allowed}'
    + '.ccui-sel::after{content:"";position:absolute;right:10px;top:50%;width:0;height:0;margin-top:-2px;'
    + 'border-left:4px solid transparent;border-right:4px solid transparent;border-top:5px solid currentColor;opacity:.65}'
    + '.ccui-menu{position:fixed;z-index:2147483100;min-width:120px;max-height:min(320px,60vh);overflow:auto;'
    + 'background:#151a25;border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:6px;'
    + 'box-shadow:0 18px 48px rgba(0,0,0,.5);color:#e9eef8;'
    + 'font:13.5px/1.5 system-ui,-apple-system,"Segoe UI","PingFang SC",sans-serif}'
    + '.ccui-menu[hidden]{display:none}'
    + '.ccui-opt{padding:7px 10px;border-radius:8px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ccui-opt.hl{background:rgba(91,156,255,.22)}'
    + '.ccui-opt[aria-selected="true"]{font-weight:700;color:#9cc0ff}'
    + '.ccui-opt[aria-disabled="true"]{opacity:.45;cursor:not-allowed}'
    + '.ccui-grp{padding:8px 10px 4px;color:#8b96a9;font-size:11.5px;letter-spacing:.4px}'
    // 浅色页
    + LIGHT_SEL + ' .ccui-box,' + LIGHT_SEL + ' .ccui-menu{background:#fff;color:#1f2430;border-color:#e3e7ee;box-shadow:0 18px 48px rgba(20,35,60,.18)}'
    + LIGHT_SEL + ' .ccui-box p{color:#4b5563}'
    + LIGHT_SEL + ' .ccui-btn{background:#f4f6fa;border-color:#dce2ea;color:#1f2430}'
    + LIGHT_SEL + ' .ccui-btn:hover{background:#e9eef6}'
    + LIGHT_SEL + ' .ccui-btn.primary{background:var(--accent,#2f6fed);border-color:transparent;color:#fff}'
    + LIGHT_SEL + ' .ccui-sel{background:#fff;border-color:#d0d5dd;color:#1f2430}'
    + LIGHT_SEL + ' .ccui-sel:hover{background:#f5f7fa}'
    + LIGHT_SEL + ' .ccui-opt.hl{background:#e8f0ff}'
    + LIGHT_SEL + ' .ccui-opt[aria-selected="true"]{color:#2563eb}'
    + LIGHT_SEL + ' .ccui-grp{color:#8b95a5}'
    + LIGHT_SEL + ' .ccui-mask{background:rgba(20,30,45,.35)}';

  function styleOnce() {
    if (document.getElementById('cc-ui-style')) { return; }
    var s = document.createElement('style');
    s.id = 'cc-ui-style';
    s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  /* ------------------------------- 弹窗 ------------------------------ */
  var openModals = [];

  /**
   * @param {{title?:string,message?:string,okText?:string,cancelText?:string,danger?:boolean}} opts
   * @returns {Promise<boolean>} 确定 true，取消/false
   */
  function dialog(opts) {
    styleOnce();
    var o = opts || {};
    return new Promise(function (resolve) {
      var mask = document.createElement('div');
      mask.className = 'ccui-mask';
      mask.setAttribute('role', 'dialog');
      mask.setAttribute('aria-modal', 'true');

      var box = document.createElement('div');
      box.className = 'ccui-box';

      var title = document.createElement('h3');
      title.textContent = o.title || (o.cancelText ? '请确认' : '提示');
      box.appendChild(title);

      var p = document.createElement('p');
      p.textContent = o.message == null ? '' : String(o.message);
      box.appendChild(p);

      var acts = document.createElement('div');
      acts.className = 'ccui-acts';

      var done = function (ok) {
        document.removeEventListener('keydown', onKey, true);
        mask.classList.remove('on');
        setTimeout(function () {
          if (mask.parentNode) { mask.parentNode.removeChild(mask); }
        }, 120);
        var i = openModals.indexOf(done);
        if (i >= 0) { openModals.splice(i, 1); }
        resolve(ok);
        if (openModals.length) { openModals[openModals.length - 1](); }
      };

      if (o.cancelText) {
        var cancel = document.createElement('button');
        cancel.className = 'ccui-btn';
        cancel.type = 'button';
        cancel.textContent = o.cancelText;
        cancel.addEventListener('click', function () { done(false); });
        acts.appendChild(cancel);
      }

      var ok = document.createElement('button');
      ok.className = 'ccui-btn ' + (o.danger ? 'danger' : 'primary');
      ok.type = 'button';
      ok.textContent = o.okText || '好';
      ok.addEventListener('click', function () { done(true); });
      acts.appendChild(ok);
      box.appendChild(acts);
      mask.appendChild(box);

      var onKey = function (e) {
        if (e.key === 'Escape') {
          e.preventDefault();
          done(!o.cancelText);
        } else if (e.key === 'Enter') {
          // 只有焦点还在弹窗里才吃掉回车，别把外面的表单顺手提交了
          if (mask.contains(document.activeElement)) {
            e.preventDefault();
            done(true);
          }
        } else if (e.key === 'Tab') {
          var focusables = box.querySelectorAll('button');
          if (!focusables.length) { return; }
          var first = focusables[0];
          var last = focusables[focusables.length - 1];
          if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        }
      };
      document.addEventListener('keydown', onKey, true);
      mask.addEventListener('click', function (e) {
        // 点遮罩等同取消（只有确认框有「取消」时才真能取消）
        if (e.target === mask) { done(!o.cancelText); }
      });

      document.body.appendChild(mask);
      requestAnimationFrame(function () { mask.classList.add('on'); });
      ok.focus();
      openModals.push(function () { ok.focus(); });
    });
  }

  /* ----------------------------- 自制下拉 ---------------------------- */
  var skinned = new WeakSet();
  var openSel = null;   // {sel, btn, menu, items, idx}

  function optionsOf(sel) {
    var out = [];
    Array.prototype.forEach.call(sel.children, function (node) {
      if (node.tagName === 'OPTGROUP') {
        out.push({group: node.label, disabled: true});
        Array.prototype.forEach.call(node.children, function (op) {
          out.push({
            group: null,
            value: op.value,
            label: op.textContent,
            disabled: node.disabled || op.disabled
          });
        });
        return;
      }
      if (node.tagName !== 'OPTION') { return; }
      out.push({group: null, value: node.value, label: node.textContent, disabled: node.disabled});
    });
    return out;
  }

  function labelOf(sel) {
    var op = sel.options[sel.selectedIndex];
    if (!op) { return sel.getAttribute('data-placeholder') || '—'; }
    return op.textContent || op.value || '—';
  }

  function closeMenu() {
    if (!openSel) { return; }
    if (openSel.menu.parentNode) { openSel.menu.parentNode.removeChild(openSel.menu); }
    if (openSel.btn) { openSel.btn.setAttribute('aria-expanded', 'false'); }
    openSel = null;
  }

  function pick(at) {
    var st = openSel;
    if (!st) { return; }
    var it = st.items[at];
    if (!it || it.disabled) { return; }
    closeMenu();
    if (st.sel.value !== it.value) {
      st.sel.value = it.value;
      st.sel.dispatchEvent(new Event('input', {bubbles: true}));
      st.sel.dispatchEvent(new Event('change', {bubbles: true}));
    }
    syncLabel(st.sel);
    st.sel.focus && st.btn.focus();
  }

  function highlight(delta) {
    var st = openSel;
    if (!st) { return; }
    var i = st.idx;
    for (var guard = 0; guard < st.items.length; guard++) {
      i = (i + delta + st.items.length) % st.items.length;
      if (!st.items[i].disabled) { break; }
    }
    st.idx = i;
    Array.prototype.forEach.call(st.menu.querySelectorAll('.ccui-opt'), function (el, k) {
      el.classList.toggle('hl', k === i);
    });
    var el = st.menu.querySelectorAll('.ccui-opt')[i];
    if (el && el.scrollIntoView) { el.scrollIntoView({block: 'nearest'}); }
  }

  function openMenu(btn, sel) {
    closeMenu();
    var items = optionsOf(sel);
    var menu = document.createElement('div');
    menu.className = 'ccui-menu';
    menu.setAttribute('role', 'listbox');
    var idx = -1;
    var optIndex = 0;
    items.forEach(function (it, i) {
      if (it.group) {
        var g = document.createElement('div');
        g.className = 'ccui-grp';
        g.textContent = it.group;
        menu.appendChild(g);
        return;
      }
      if (it.value === sel.value) { idx = optIndex; }
      var el = document.createElement('div');
      el.className = 'ccui-opt';
      el.setAttribute('role', 'option');
      el.setAttribute('aria-selected', it.value === sel.value ? 'true' : 'false');
      if (it.disabled) { el.setAttribute('aria-disabled', 'true'); }
      el.textContent = it.label;
      var at = i;
      el.addEventListener('click', function () { pick(at); });
      el.addEventListener('mousemove', function () {
        if (!openSel) { return; }
        openSel.idx = at;
        Array.prototype.forEach.call(menu.querySelectorAll('.ccui-opt'), function (x, k) {
          x.classList.toggle('hl', x === el && (openSel.items[at] && !openSel.items[at].disabled));
          if (openSel.items[at] && openSel.items[at].disabled) { x.classList.remove('hl'); }
          void k;
        });
      });
      menu.appendChild(el);
      optIndex++;
    });
    document.body.appendChild(menu);

    // 贴着按钮摆，下面放不下就往上翻
    var r = btn.getBoundingClientRect();
    menu.style.minWidth = Math.max(120, Math.round(r.width)) + 'px';
    menu.style.left = Math.round(Math.min(r.left, window.innerWidth - menu.offsetWidth - 8)) + 'px';
    var below = r.bottom + 6;
    var top = below;
    if (below + menu.offsetHeight > window.innerHeight - 8) {
      top = Math.max(8, r.top - menu.offsetHeight - 6);
    }
    menu.style.top = Math.round(top) + 'px';

    openSel = {sel: sel, btn: btn, menu: menu, items: items, idx: idx};
    btn.setAttribute('aria-expanded', 'true');
    highlight(0);
  }

  function syncLabel(sel) {
    var btn = sel.__ccBtn;
    if (!btn) { return; }
    var text = labelOf(sel);
    if (btn.getAttribute('data-text') !== text) {
      btn.setAttribute('data-text', text);
      var span = btn.querySelector('.ccui-txt');
      if (span) { span.textContent = text; } else { btn.textContent = text; }
    }
    btn.disabled = !!sel.disabled;
    btn.setAttribute('aria-disabled', sel.disabled ? 'true' : 'false');
    if (sel.disabled && openSel && openSel.sel === sel) { closeMenu(); }
  }

  function skin(sel) {
    if (skinned.has(sel) || sel.getAttribute('data-cc-skip') != null) { return; }
    skinned.add(sel);
    styleOnce();

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ccui-sel " + (sel.className || "");
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");
    if (sel.title) { btn.title = sel.title; }
    if (sel.id) { btn.setAttribute("data-for", sel.id); }
    var txt = document.createElement("span");
    txt.className = "ccui-txt";
    txt.textContent = labelOf(sel);
    btn.appendChild(txt);
    btn.setAttribute("data-text", labelOf(sel));

    // 先量一下原生下拉的自然宽度，再把它藏起来：按钮照它的尺寸画，表格与工具栏不会被挤变形
    var w = Math.round(sel.getBoundingClientRect().width);
    var maxW = sel.style.maxWidth || "";
    sel.__ccMeasure = function () {
      var keep = {position: sel.style.position, opacity: sel.style.opacity, width: sel.style.width,
        height: sel.style.height, left: sel.style.left, top: sel.style.top};
      sel.style.position = "static";
      sel.style.opacity = "0";
      sel.style.width = "auto";
      sel.style.height = "auto";
      sel.style.left = "auto";
      sel.style.top = "auto";
      var natural = Math.round(sel.getBoundingClientRect().width);
      sel.style.position = keep.position;
      sel.style.opacity = keep.opacity;
      sel.style.width = keep.width;
      sel.style.height = keep.height;
      sel.style.left = keep.left;
      sel.style.top = keep.top;
      return natural > 8 ? natural : 0;
    };

    var wrap = document.createElement("span");
    wrap.className = "ccui-wrap";
    wrap.style.cssText = "position:relative;display:inline-block;max-width:100%;vertical-align:middle;";
    if (sel.parentNode) {
      sel.parentNode.insertBefore(wrap, sel);
      wrap.appendChild(sel);
      wrap.appendChild(btn);
    }

    // 原生 select 留在 DOM 里（.value / .options / change 都能用），只是叠在按钮下面看不见
    sel.style.position = "absolute";
    sel.style.left = "0";
    sel.style.top = "0";
    sel.style.width = "100%";
    sel.style.height = "100%";
    sel.style.opacity = "0";
    sel.style.pointerEvents = "none";
    sel.style.margin = "0";
    sel.setAttribute("tabindex", "-1");
    sel.setAttribute("aria-hidden", "true");
    sel.__ccBtn = btn;
    if (w > 8) { btn.style.width = w + "px"; }
    if (maxW) { btn.style.maxWidth = maxW; }

    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (sel.disabled) { return; }
      if (openSel && openSel.sel === sel) { closeMenu(); return; }
      openMenu(btn, sel);
    });
    btn.addEventListener("keydown", function (e) {
      if (sel.disabled) { return; }
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        if (!openSel) { openMenu(btn, sel); } else { highlight(1); }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!openSel) { openMenu(btn, sel); } else { highlight(-1); }
      } else if (e.key === "Escape") {
        closeMenu();
      }
    });
    sel.addEventListener("change", function () {
      syncLabel(sel);
      if (sel.__ccSig !== sigOf(sel)) {
        sel.__ccSig = sigOf(sel);
        var natural = sel.__ccMeasure();
        if (natural) { btn.style.width = natural + "px"; }
      }
    });
    sel.__ccSig = sigOf(sel);
  }

  /** 选项集合的指纹：变了才重量一次宽度（动态填充选项的页面靠这个跟上） */
  function sigOf(sel) {
    var parts = [];
    for (var i = 0; i < sel.options.length; i++) { parts.push(sel.options[i].text); }
    return parts.join("\u0001");
  }

  // 弹窗里的键盘操作，以及菜单开着时的方向键
  document.addEventListener('keydown', function (e) {
    if (!openSel) { return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); highlight(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); highlight(-1); }
    else if (e.key === 'Enter' || e.key === ' ') {
      if (openSel.btn === document.activeElement || openSel.menu.contains(document.activeElement)) {
        e.preventDefault();
        pick(openSel.idx);
      }
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') { e.preventDefault(); }
      closeMenu();
    }
  }, true);

  document.addEventListener('click', function (e) {
    if (!openSel) { return; }
    if (openSel.menu.contains(e.target) || openSel.btn.contains(e.target)) { return; }
    closeMenu();
  }, true);
  window.addEventListener('resize', closeMenu);
  window.addEventListener('scroll', closeMenu, true);

  function scan(root) {
    var scope = root || document;
    if (!scope.querySelectorAll) { return; }
    Array.prototype.forEach.call(scope.querySelectorAll('select'), skin);
    Array.prototype.forEach.call(scope.querySelectorAll('select'), syncLabel);
  }

  // 定时对一下标签与宽度：页面里常见 `sel.value = x` 这种赋值，不会触发 change
  var tick = 0;
  setInterval(function () {
    if (document.hidden) { return; }
    tick++;
    Array.prototype.forEach.call(document.querySelectorAll('select'), function (sel) {
      if (!skinned.has(sel)) { skin(sel); }
      syncLabel(sel);
      var sig = sigOf(sel);
      if (sel.__ccSig !== sig) {
        sel.__ccSig = sig;
        var natural = sel.__ccMeasure && sel.__ccMeasure();
        if (natural && sel.__ccBtn) { sel.__ccBtn.style.width = natural + "px"; }
      }
    });
  }, 250);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { scan(); });
  } else {
    scan();
  }
  // 页面上动态插入的 select（线路图里到处都是）也要接住
  new MutationObserver(function (records) {
    for (var i = 0; i < records.length; i++) {
      var added = records[i].addedNodes;
      for (var j = 0; j < added.length; j++) {
        var n = added[j];
        if (n.nodeType !== 1) { continue; }
        if (n.tagName === 'SELECT') { skin(n); } else if (n.querySelectorAll) { scan(n); }
      }
    }
  }).observe(document.documentElement, {childList: true, subtree: true});

  window.ccUI = {
    version: VERSION,
    alert: function (message, opts) {
      var o = Object.assign({message: message, okText: '知道了'}, opts || {});
      return dialog(o);
    },
    confirm: function (message, opts) {
      var o = Object.assign({message: message, okText: '继续', cancelText: '取消'}, opts || {});
      return dialog(o);
    },
    dialog: dialog,
    scan: scan,
    closeMenu: closeMenu
  };
})();
