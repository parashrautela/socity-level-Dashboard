/* ==========================================================================
   TUCKIT SOCIETY DASHBOARD — LOGIN CONTROLLER & AMBIENT VISUAL
   ========================================================================== */

const SESSION_KEY = 'tuckit.society.session';

const DEMO_USERS = {
  admin: {
    id: 'STF-01',
    email: 'r.iyer@greenwoodpalms.org',
    password: '••••••••••••',
    name: 'Rajeshwar Iyer',
    role: 'Society Admin (RWA)',
  },
  guard: {
    id: 'STF-03',
    email: 'gate1.security@greenwoodpalms.org',
    password: '••••••••••••',
    name: 'Ramesh Bahadur',
    role: 'Security Supervisor (Gate 1)',
  },
};

document.addEventListener('DOMContentLoaded', () => {
  initAmbientLightCanvas();
  initLoginForm();
});

/* ==========================================================================
   AMBIENT GLOWING RIBBON CANVAS ANIMATION
   Renders the living, flowing fiery amber/crimson light beam with micro-grid
   ========================================================================== */
function initAmbientLightCanvas() {
  const canvas = document.getElementById('ambientCanvas');
  const container = document.getElementById('canvasContainer');
  if (!canvas || !container) return;

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let animationFrameId = null;
  let startTime = performance.now();

  // Mouse interactivity with smooth spring damping
  let mouse = { x: 0.5, y: 0.5, targetX: 0.5, targetY: 0.5 };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = container.getBoundingClientRect();
    width = rect.width;
    height = rect.height;

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }

  window.addEventListener('resize', resize, { passive: true });
  resize();

  container.addEventListener('mousemove', (e) => {
    const rect = container.getBoundingClientRect();
    mouse.targetX = (e.clientX - rect.left) / rect.width;
    mouse.targetY = (e.clientY - rect.top) / rect.height;
  }, { passive: true });

  container.addEventListener('mouseleave', () => {
    mouse.targetX = 0.5;
    mouse.targetY = 0.5;
  }, { passive: true });

  // Check reduced motion preference
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function render(time) {
    const t = (time - startTime) * 0.001;

    // Smooth mouse interpolation
    mouse.x += (mouse.targetX - mouse.x) * 0.04;
    mouse.y += (mouse.targetY - mouse.y) * 0.04;

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Deep Midnight Charcoal / Slate Base
    const bgGradient = ctx.createLinearGradient(0, 0, width * 0.4, height);
    bgGradient.addColorStop(0, '#0c0f17');
    bgGradient.addColorStop(0.5, '#121622');
    bgGradient.addColorStop(1, '#090b10');
    ctx.fillStyle = bgGradient;
    ctx.fillRect(0, 0, width, height);

    // Ambient deep background warm tint
    const ambientGlow = ctx.createRadialGradient(
      width * 0.65 + (mouse.x - 0.5) * 40,
      height * 0.75 + (mouse.y - 0.5) * 40,
      10,
      width * 0.65,
      height * 0.75,
      width * 0.9
    );
    ambientGlow.addColorStop(0, 'rgba(180, 40, 20, 0.18)');
    ambientGlow.addColorStop(0.5, 'rgba(120, 15, 45, 0.1)');
    ambientGlow.addColorStop(1, 'transparent');
    ctx.fillStyle = ambientGlow;
    ctx.fillRect(0, 0, width, height);

    // 2. Draw Living Glowing Curved Light Ribbon
    // We sample spline points along Y from top to bottom
    const steps = 60;
    const points = [];
    const mouseInfluence = (mouse.x - 0.5) * 50;

    for (let i = 0; i <= steps; i++) {
      const prog = i / steps;
      const y = prog * height;

      // Compound sinusoidal harmonics for natural fluid movement
      const wave1 = Math.sin(prog * 3.4 + t * 0.75) * 38;
      const wave2 = Math.cos(prog * 5.2 - t * 0.95) * 22;
      const wave3 = Math.sin(prog * 2.1 + t * 0.4) * 28;

      // Base arch: starts near left-center (0.35), curves slightly inward then down-right (0.68)
      const baseArch = width * (0.32 + 0.38 * Math.pow(prog, 1.25));

      const x = baseArch + wave1 + wave2 + wave3 + (mouseInfluence * (1 - prog * 0.5));
      points.push({ x, y, prog });
    }

    // Layer 1: Broad Deep Crimson / Rose Halo
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < points.length; i += 2) {
      const pt = points[i];
      const radius = 130 + Math.sin(pt.prog * 6 + t) * 25;
      const radGrad = ctx.createRadialGradient(pt.x, pt.y, 4, pt.x, pt.y, radius);
      radGrad.addColorStop(0, 'rgba(195, 24, 75, 0.38)');
      radGrad.addColorStop(0.4, 'rgba(170, 30, 40, 0.22)');
      radGrad.addColorStop(1, 'transparent');

      ctx.fillStyle = radGrad;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Layer 2: Fiery Terracotta & Vivid Orange Body
    for (let i = 0; i < points.length; i += 2) {
      const pt = points[i];
      const radius = 80 + Math.cos(pt.prog * 5 - t * 1.2) * 16;
      const radGrad = ctx.createRadialGradient(pt.x, pt.y, 2, pt.x, pt.y, radius);
      radGrad.addColorStop(0, 'rgba(240, 85, 20, 0.75)');
      radGrad.addColorStop(0.35, 'rgba(230, 60, 15, 0.5)');
      radGrad.addColorStop(0.7, 'rgba(190, 20, 50, 0.25)');
      radGrad.addColorStop(1, 'transparent');

      ctx.fillStyle = radGrad;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Layer 3: Brilliant Golden Amber Core Light
    for (let i = 0; i < points.length; i += 1) {
      const pt = points[i];
      const radius = 42 + Math.sin(pt.prog * 8 + t * 1.6) * 8;
      const radGrad = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, radius);
      radGrad.addColorStop(0, 'rgba(255, 175, 45, 0.95)');
      radGrad.addColorStop(0.4, 'rgba(255, 120, 20, 0.75)');
      radGrad.addColorStop(0.8, 'rgba(220, 50, 15, 0.3)');
      radGrad.addColorStop(1, 'transparent');

      ctx.fillStyle = radGrad;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Layer 4: Incandescent Hot Filament / Center Spine Highlight
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 230, 160, 0.65)';
    ctx.shadowColor = 'rgba(255, 190, 60, 0.9)';
    ctx.shadowBlur = 18;

    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length - 1; i++) {
      const xc = (points[i].x + points[i + 1].x) / 2;
      const yc = (points[i].y + points[i + 1].y) / 2;
      ctx.quadraticCurveTo(points[i].x, points[i].y, xc, yc);
    }
    ctx.lineTo(points[points.length - 1].x, points[points.length - 1].y);
    ctx.stroke();

    // Reset shadow & blend mode
    ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = 'source-over';

    ctx.restore();

    if (!prefersReducedMotion) {
      animationFrameId = requestAnimationFrame(render);
    }
  }

  // Handle visibility state to save battery when tab is backgrounded
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
    } else {
      if (!prefersReducedMotion) {
        startTime = performance.now();
        animationFrameId = requestAnimationFrame(render);
      }
    }
  });

  animationFrameId = requestAnimationFrame(render);
}

/* ==========================================================================
   LOGIN FORM INTERACTIONS & SESSION HANDLING
   ========================================================================== */
function initLoginForm() {
  const loginForm = document.getElementById('loginForm');
  const emailInput = document.getElementById('email');
  const passwordInput = document.getElementById('password');
  const submitBtn = document.getElementById('submitBtn');
  const passwordToggle = document.getElementById('passwordToggle');
  const iconEye = passwordToggle?.querySelector('.icon-eye');
  const iconEyeOff = passwordToggle?.querySelector('.icon-eye-off');
  const forgotPasswordLink = document.getElementById('forgotPasswordLink');
  const signUpLink = document.getElementById('signUpLink');
  const demoButtons = document.querySelectorAll('[data-demo]');
  const toast = document.getElementById('loginToast');

  let toastTimer = null;

  function showToast(message, type = 'info', duration = 3500) {
    if (!toast) return;
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.className = `login-toast is-active ${type === 'error' ? 'login-toast--error' : type === 'success' ? 'login-toast--success' : ''}`;
    
    toastTimer = setTimeout(() => {
      toast.classList.remove('is-active');
    }, duration);
  }

  /* -------------------------------------------------- Password Visibility */
  if (passwordToggle && passwordInput) {
    passwordToggle.addEventListener('click', () => {
      const isPassword = passwordInput.type === 'password';
      passwordInput.type = isPassword ? 'text' : 'password';
      passwordToggle.setAttribute('aria-pressed', isPassword ? 'true' : 'false');
      passwordToggle.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
      
      if (iconEye && iconEyeOff) {
        iconEye.style.display = isPassword ? 'none' : 'block';
        iconEyeOff.style.display = isPassword ? 'block' : 'none';
      }
    });
  }

  /* ------------------------------------------------- Informational Links */
  if (forgotPasswordLink) {
    forgotPasswordLink.addEventListener('click', (e) => {
      e.preventDefault();
      showToast('Password resets are managed by your RWA Administrator or Tuckit Ops.', 'info', 4500);
    });
  }

  /* ----------------------------------------------------- Form Submission */
  if (loginForm) {
    loginForm.addEventListener('submit', (e) => {
      e.preventDefault();

      const email = emailInput.value.trim().toLowerCase();
      const password = passwordInput.value;

      if (!email) {
        showToast('Please enter your society email address.', 'error');
        emailInput.focus();
        return;
      }

      if (!password) {
        showToast('Please enter your password.', 'error');
        passwordInput.focus();
        return;
      }

      // Check user match or fallback to admin
      let matchedUser = Object.values(DEMO_USERS).find((u) => u.email.toLowerCase() === email);
      const userId = matchedUser ? matchedUser.id : 'STF-01';

      // Set loading state
      submitBtn.classList.add('is-loading');
      submitBtn.disabled = true;

      // Save session in localStorage so the main dashboard opens with this authenticated user
      try {
        localStorage.setItem(SESSION_KEY, JSON.stringify({ userId }));
      } catch (err) {
        console.warn('Could not save session', err);
      }

      showToast('Signing in...', 'success', 2000);

      // Smooth simulated auth latency and redirect
      setTimeout(() => {
        window.location.href = 'index.html';
      }, 750);
    });
  }
}
