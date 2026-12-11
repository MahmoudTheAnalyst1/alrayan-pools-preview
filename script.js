/* Al Rayan Pools — shared interactions and privacy-aware measurement */
(() => {
  'use strict';
  // Keep the temporary GitHub Pages preview out of search results.
  // This condition intentionally does not affect the future production domain.
  if (window.location.hostname === 'mahmoudtheanalyst1.github.io' &&
      window.location.pathname.startsWith('/alrayan-pools-preview/')) {
    let robotsMeta = document.querySelector('meta[name="robots"]');
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.content = 'noindex,follow';
  }

  const CONFIG = window.AL_RAYAN_CONFIG || {};
  const CONSENT_KEY = 'alrayan_tracking_consent_v1';
  const isConfigured = (value, pattern) => typeof value === 'string' && !/(?:placeholder|x{3,}|_ID)/i.test(value) && pattern.test(value);
  const setResponsiveImage = (image, src, alt) => {
    if (!image || !src) return;
    image.src = src;
    image.srcset = src.endsWith('.webp') ? src + ' 1x, ' + src.replace('.webp', '@2x.webp') + ' 2x' : '';
    image.alt = alt || image.alt || '';
    image.width = 551;
    image.height = 230;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.style.aspectRatio = '551 / 230';
    image.style.objectFit = 'cover';
  };

  let runtimeConsent = null;
  try {
    const storedConsent = localStorage.getItem(CONSENT_KEY);
    if (storedConsent === 'accepted' || storedConsent === 'rejected') runtimeConsent = storedConsent;
  } catch (_) {
    // Storage failure is never interpreted as consent.
  }

  let analyticsAllowed = runtimeConsent === 'accepted';
  let consentGeneration = 0;
  let ga4LoadState = 'idle';
  let ga4ScriptElement = null;
  let ga4Initialized = Boolean(window.__alRayanGa4Initialized);
  let pageViewSent = Boolean(window.__alRayanPageViewSent);
  let gtmActive = Boolean(window.__alRayanGtmActive);
  let optionalTrackersLoaded = false;
  let queuedManualEvents = [];

  const getConsent = () => runtimeConsent;
  const hasAnalyticsConsent = () => getConsent() === 'accepted' && analyticsAllowed;

  const persistConsent = (choice) => {
    if (choice !== 'accepted' && choice !== 'rejected') return false;

    // Invalidate callbacks from every earlier consent decision.
    consentGeneration += 1;
    runtimeConsent = choice;
    analyticsAllowed = choice === 'accepted';

    if (choice === 'rejected') {
      stopGa4Events();
    } else if (ga4LoadState === 'error') {
      // A new explicit acceptance is the only retry after a load failure.
      ga4LoadState = 'idle';
    }

    try {
      localStorage.setItem(CONSENT_KEY, choice);
      return true;
    } catch (_) {
      // An explicit choice remains valid for this page session only.
      return false;
    }
  };

  const stopGa4Events = () => {
    // Close the gate before touching scripts or queued commands.
    analyticsAllowed = false;
    const pendingScript = ga4ScriptElement;
    ga4ScriptElement = null;
    ga4LoadState = ga4Initialized ? 'loaded' : 'idle';
    if (pendingScript) pendingScript.remove();

    const queue = window.dataLayer;
    if (!Array.isArray(queue)) {
      queuedManualEvents = [];
      return;
    }

    // Remove only this site's unconsumed manual event commands.
    for (let index = queue.length - 1; index >= 0; index -= 1) {
      if (queuedManualEvents.includes(queue[index])) queue.splice(index, 1);
    }
    queuedManualEvents = [];
  };

  const pushEvent = (name, parameters = {}) => {
    window.dataLayer = window.dataLayer || [];
    queuedManualEvents = queuedManualEvents.filter((item) => window.dataLayer.includes(item));
    const item = { event: name, ...parameters };
    window.dataLayer.push(item);
    queuedManualEvents.push(item);
  };

  const loadScript = (src, id) => {
    if (document.getElementById(id)) return;
    const script = document.createElement('script');
    script.async = true;
    script.src = src;
    script.id = id;
    document.head.appendChild(script);
  };

  const canSendAnalytics = () => (
    hasAnalyticsConsent() && (gtmActive || ga4Initialized)
  );

  const dispatchAnalyticsEvent = (name, parameters = {}) => {
    if (!canSendAnalytics()) return false;

    if (gtmActive) {
      pushEvent(name, parameters);
      return true;
    }

    if (!ga4Initialized || typeof window.gtag !== 'function') return false;
    window.gtag('event', name, parameters);
    return true;
  };

  const installGtagGate = () => {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () {
      const command = arguments[0];
      if (command === 'event' && !canSendAnalytics()) return;
      if ((command === 'js' || command === 'config') && !hasAnalyticsConsent()) return;
      queuedManualEvents = queuedManualEvents.filter((item) => window.dataLayer.includes(item));
      window.dataLayer.push(arguments);
      if (command === 'event') queuedManualEvents.push(arguments);
    };
  };

  const loadOptionalTrackers = () => {
    if (optionalTrackersLoaded) return;
    optionalTrackersLoaded = true;

    if (isConfigured(CONFIG.clarityProjectId, /^[a-z0-9]{5,20}$/i)) {
      (function(c,l,a,r,i,t,y){ c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments);};
        t=l.createElement(r);t.async=1;t.src='https://www.clarity.ms/tag/'+i;
        y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
      })(window, document, 'clarity', 'script', CONFIG.clarityProjectId);
    }

    if (isConfigured(CONFIG.metaPixelId, /^\d{5,20}$/)) {
      !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
        n.callMethod.apply(n,arguments):n.queue.push(arguments);};if(!f._fbq)f._fbq=n;
        n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
        t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s);
      }(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
      window.fbq('init', CONFIG.metaPixelId);
      window.fbq('track', 'PageView');
    }
  };

  const loadMeasurement = () => {
    if (!hasAnalyticsConsent()) return;

    loadOptionalTrackers();

    // Preserve the existing GTM-first configuration path.
    if (isConfigured(CONFIG.gtmId, /^GTM-[A-Z0-9]+$/)) {
      if (!gtmActive) {
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
        loadScript('https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(CONFIG.gtmId), 'alrayan-gtm');
        gtmActive = true;
        window.__alRayanGtmActive = true;
        window.__alRayanMeasurementLoaded = true;
      }
      return;
    }

    if (!isConfigured(CONFIG.ga4MeasurementId, /^G-[A-Z0-9]+$/)) return;
    if (ga4Initialized || ga4LoadState === 'loading' || ga4LoadState === 'loaded') return;

    const script = document.createElement('script');
    script.async = true;
    script.id = 'alrayan-ga4';
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' +
      encodeURIComponent(CONFIG.ga4MeasurementId);

    installGtagGate();
    ga4LoadState = 'loading';
    ga4ScriptElement = script;

    script.onload = () => {
      // Only the currently registered script may complete this load.
      if (ga4ScriptElement !== script) return;

      ga4ScriptElement = null;

      // A repeated Accept keeps this request valid; use the current consent
      // generation when the script finishes rather than the request's old one.
      if (!hasAnalyticsConsent()) {
        ga4LoadState = 'idle';
        return;
      }
      if (ga4Initialized) {
        ga4LoadState = 'loaded';
        return;
      }

      const generationAtInitialization = consentGeneration;
      if (generationAtInitialization !== consentGeneration || !hasAnalyticsConsent()) {
        ga4LoadState = 'idle';
        return;
      }
      window.gtag('js', new Date());

      if (generationAtInitialization !== consentGeneration || !hasAnalyticsConsent()) {
        ga4LoadState = 'idle';
        return;
      }
      window.gtag('config', CONFIG.ga4MeasurementId, {
        anonymize_ip: true,
        send_page_view: false
      });

      ga4Initialized = true;
      ga4LoadState = 'loaded';
      window.__alRayanGa4Initialized = true;
      window.__alRayanMeasurementLoaded = true;

      // The explicit page_view is sent once, only after successful configuration.
      if (
        !pageViewSent &&
        generationAtInitialization === consentGeneration &&
        hasAnalyticsConsent()
      ) {
        const sent = dispatchAnalyticsEvent('page_view', {
          page_location: window.location.href,
          page_path: window.location.pathname,
          page_title: document.title,
          device_category: window.matchMedia('(max-width: 767px)').matches ? 'mobile' : 'desktop'
        });
        if (sent) {
          pageViewSent = true;
          window.__alRayanPageViewSent = true;
        }
      }
    };

    script.onerror = () => {
      if (ga4ScriptElement !== script) return;
      ga4ScriptElement = null;
      ga4LoadState = 'error';
      script.remove();
      console.warn('Al Rayan Pools: GA4 failed to load; analytics remains inactive.');
    };

    document.head.appendChild(script);
  };

  const track = (name, parameters = {}) => {
    if (!hasAnalyticsConsent()) return;

    // Events before direct GA4 initialization are intentionally dropped.
    dispatchAnalyticsEvent(name, parameters);

    // Preserve existing Meta lead behavior; Meta withdrawal is outside this GA4 fix.
    if (typeof window.fbq === 'function' && name === 'generate_lead') {
      window.fbq('track', 'Lead');
    }
  };

  const showConsentBanner = () => {
    const consent = getConsent();
    if (consent) {
      if (consent === 'accepted') loadMeasurement();
      return;
    }

    const banner = document.createElement('aside');
    banner.className = 'consent-banner';
    banner.setAttribute('aria-label', 'إعدادات الخصوصية');
    banner.innerHTML = '<div><strong>اختيارات الخصوصية</strong><p>قد يستخدم الموقع أدوات قياس اختيارية لفهم الأداء وتحسين التجربة. لن تُحمّل أدوات التحليل أو التسويق قبل اختيارك. يمكنك الموافقة أو الرفض.</p><a href="privacy.html">راجع سياسة الخصوصية</a></div><div class="consent-actions"><button type="button" class="btn btn-primary" data-consent="accepted">أوافق على القياس</button><button type="button" class="btn btn-outline consent-reject" data-consent="rejected">رفض القياس</button></div>';
    document.body.appendChild(banner);
    banner.querySelectorAll('[data-consent]').forEach((button) => {
      button.addEventListener('click', () => {
        const choice = button.dataset.consent;
        persistConsent(choice);
        banner.remove();
        if (choice === 'accepted') loadMeasurement();
      });
    });
  };


  const EMIRATE_NAMES = {
    'dubai':'دبي','abu-dhabi':'أبوظبي','sharjah':'الشارقة','ajman':'عجمان',
    'ras-al-khaimah':'رأس الخيمة','fujairah':'الفجيرة','umm-al-quwain':'أم القيوين'
  };
  const getPageEmirate = () => {
    const segments = window.location.pathname.split('/').filter(Boolean);
    const slug = segments.find((segment) => Object.prototype.hasOwnProperty.call(EMIRATE_NAMES, segment));
    return slug ? EMIRATE_NAMES[slug] : '';
  };

  const configureContactLinks = () => {
    const phone = (CONFIG.phoneNumber || '').replace(/[^0-9+]/g, '');
    const wa = (CONFIG.whatsappNumber || '').replace(/[^0-9]/g, '');
    if (phone && phone.length >= 7) {
      document.querySelectorAll('[data-phone-link], a[href^="tel:"]').forEach((link) => {
        link.href = 'tel:' + phone;
        if (link.textContent.includes('YOUR_') || link.textContent.includes('PLACEHOLDER')) link.textContent = '056 802 0563';
        link.setAttribute('aria-label', 'اتصل بالريان على 056 802 0563');
      });
    }
    if (wa && wa.length >= 8) {
      document.querySelectorAll('[data-wa-link], a[href*="wa.me"]').forEach((link) => {
        link.href = 'https://wa.me/' + wa;
        if (link.textContent.includes('YOUR_') || link.textContent.includes('PLACEHOLDER')) link.textContent = '056 802 0563';
        link.setAttribute('aria-label', 'تواصل مع الريان عبر واتساب على 056 802 0563');
      });
    }
  };

  const applyPageContent = () => {
    const path = window.location.pathname;
    const serviceLabels = {
      'pool-construction':'ناقش إنشاء مسبحك ومواصفات تنفيذه',
      'pool-design':'ابدأ بتخطيط مسبح ينسجم مع عقارك',
      'pool-building':'اطلب مراجعة مراحل بناء المسبح',
      'pool-maintenance':'رتّب فحصاً فنياً لنظام المسبح',
      'pool-cleaning':'اطلب خطة عناية وتنظيف للمسبح',
      'pool-repair':'حدّد مواضع التلف وخيارات الإصلاح',
      'leak-detection':'اطلب فحصاً لتحديد مصدر فقد المياه',
      'filter-maintenance':'راجع كفاءة الترشيح وجودة المياه',
      'pump-maintenance':'اطلب فحص المضخة ودورة التدوير',
      'water-disinfection':'راجع مؤشرات المياه وخيارات المعالجة',
      'equipment-supply':'حدّد المعدات المناسبة لمواصفات الحوض',
      'equipment-installation':'اطلب تنسيق تركيب معدات المسبح',
      'pool-renovation':'استكشف حلول تجديد الحوض والتشطيبات'
    };
    const serviceNames = {
      'pool-construction':'إنشاء المسابح','pool-design':'تصميم المسابح','pool-building':'بناء المسابح',
      'pool-maintenance':'صيانة المسابح','pool-cleaning':'تنظيف المسابح','pool-repair':'إصلاح المسابح',
      'leak-detection':'كشف تسربات المسابح','filter-maintenance':'صيانة فلاتر المسابح',
      'pump-maintenance':'صيانة مضخات المسابح','water-disinfection':'تعقيم مياه المسابح',
      'equipment-supply':'توريد معدات المسابح','equipment-installation':'تركيب معدات المسابح',
      'pool-renovation':'تجديد المسابح'
    };
    const serviceImageAlts = {
      'pool-construction':'فريق عمل في موقع إنشاء حوض سباحة خرساني',
      'pool-design':'مسبح فيلا فاخر عند الغروب تحيط به أشجار النخيل',
      'pool-building':'فريق عمل في موقع إنشاء حوض سباحة خرساني',
      'pool-maintenance':'نظام ترشيح ومضخات وصمامات لتدوير مياه المسبح',
      'pool-cleaning':'فني ينظف سطح المسبح بشبكة التنظيف',
      'pool-repair':'فني يعالج بلاط وتشطيب حافة المسبح',
      'leak-detection':'نظام ترشيح ومضخات وصمامات لتدوير مياه المسبح',
      'filter-maintenance':'نظام ترشيح ومضخات وصمامات لتدوير مياه المسبح',
      'pump-maintenance':'نظام ترشيح ومضخات وصمامات لتدوير مياه المسبح',
      'water-disinfection':'فني يفحص جودة مياه المسبح بأدوات القياس',
      'equipment-supply':'نظام ترشيح ومضخات وصمامات لتدوير مياه المسبح',
      'equipment-installation':'نظام ترشيح ومضخات وصمامات لتدوير مياه المسبح',
      'pool-renovation':'فني يعالج بلاط وتشطيب حافة المسبح'
    };
    const serviceImages = {
      'pool-construction':'images/client-library/services/pool_construction.webp',
      'pool-design':'images/client-library/hero/luxury-villa-pool.webp',
      'pool-building':'images/client-library/services/pool_construction.webp',
      'pool-maintenance':'images/client-library/services/filtration_equipment.webp',
      'pool-cleaning':'images/client-library/maintenance/pool_cleaning.webp',
      'pool-repair':'images/client-library/maintenance/pool_tile_repair.webp',
      'leak-detection':'images/client-library/services/filtration_equipment.webp',
      'filter-maintenance':'images/client-library/services/filtration_equipment.webp',
      'pump-maintenance':'images/client-library/services/filtration_equipment.webp',
      'water-disinfection':'images/client-library/maintenance/water_quality_testing.webp',
      'equipment-supply':'images/client-library/services/filtration_equipment.webp',
      'equipment-installation':'images/client-library/services/filtration_equipment.webp',
      'pool-renovation':'images/client-library/maintenance/pool_tile_repair.webp'
    };
    const emirateNames = {'dubai':'دبي','abu-dhabi':'أبوظبي','sharjah':'الشارقة','ajman':'عجمان','ras-al-khaimah':'رأس الخيمة','fujairah':'الفجيرة','umm-al-quwain':'أم القيوين'};
    const parts = path.split('/').filter(Boolean);
    const cityIndex = parts.indexOf('cities');
    const city = cityIndex >= 0 ? parts[cityIndex + 1] : '';
    const service = parts.length ? parts[parts.length - 1].replace(/\.html$/, '') : '';
    if (city && emirateNames[city] && serviceLabels[service]) {
      document.querySelectorAll('a[href*="#contact"],a[href*="#quote"]').forEach((link) => {
        if (/تقييم|استشارة|عرض سعر|مراجعة/.test(link.textContent)) link.textContent = serviceLabels[service];
      });
      const image = document.querySelector('.service-page-image img');
      if (image && serviceImages[service]) {
        setResponsiveImage(image, serviceImages[service], serviceImageAlts[service]);
      }
      if (service === 'pool-renovation') {
        const figure = document.querySelector('.service-page-image');
        if (figure && !figure.querySelector('[data-renovation-detail]')) {
          const detail = document.createElement('img');
          setResponsiveImage(detail, 'images/client-library/maintenance/pool_tile_repair.webp', 'فني يعالج بلاط وتشطيب حافة المسبح');
          detail.dataset.renovationDetail = 'true';
          figure.appendChild(detail);
        }
      }
    }
    const cityImages = {
      'dubai':'images/client-library/hero/luxury-villa-pool.webp',
      'abu-dhabi':'images/client-library/projects/resort-pool.webp',
      'sharjah':'images/client-library/gallery/waterfall-pool.webp',
      'ajman':'images/client-library/services/pool_construction.webp',
      'ras-al-khaimah':'images/client-library/hero/night-pool.webp',
      'fujairah':'images/client-library/gallery/underwater-lighting.webp',
      'umm-al-quwain':'images/client-library/gallery/waterfall-detail.webp'
    };
    if (city && emirateNames[city] && !serviceLabels[service]) {
      const hero = document.querySelector('.page-hero .container');
      if (hero) {
        const existingHeroImage = hero.querySelector('img') || document.querySelector('.service-page-image img');
        if (existingHeroImage) {
          setResponsiveImage(existingHeroImage, cityImages[city], 'مسبح بتصميم يعكس طبيعة العقارات في ' + emirateNames[city] + ' — صورة تعريفية');
        } else if (!hero.querySelector('[data-emirate-hero]')) {
        const figure = document.createElement('figure');
        figure.className = 'emirate-hero-image';
        figure.dataset.emirateHero = 'true';
        figure.innerHTML = '<img src="' + cityImages[city] + '" srcset="' + cityImages[city] + ' 1x, ' + cityImages[city].replace('.webp','@2x.webp') + ' 2x" width="551" height="230" loading="lazy" decoding="async" style="aspect-ratio:551/230;object-fit:cover" alt="مسبح بتصميم يعكس طبيعة العقارات في ' + emirateNames[city] + ' — صورة تعريفية"><figcaption>صورة تعريفية من مكتبة الصور</figcaption>';
        const breadcrumb = hero.querySelector('.breadcrumbs');
        if (breadcrumb) breadcrumb.insertAdjacentElement('afterend', figure);
        else hero.insertAdjacentElement('afterbegin', figure);
        }
      }
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      node.nodeValue = node.nodeValue.replace(/استشارة مجانية/g, 'استشارة فنية').replace(/مجانية/g, 'فنية').replace(/مجاني/g, 'مخصص').replace(/خلال دقائق/g, '');
    }
  };

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = String(new Date().getFullYear()); });
    configureContactLinks();
    applyPageContent();
    showConsentBanner();

    // Consistent fine-line SVG service and contact icons.
    const iconPaths = [
      '<path d="M3 20 12 4l9 16H3Z"/><path d="M8 15h8"/>',
      '<path d="M4 20V8l8-4 8 4v12"/><path d="M8 20v-7h8v7"/>',
      '<path d="M4 7h16M6 7v12h12V7M9 4h6M9 11h6M9 15h6"/>',
      '<path d="M4 14a8 8 0 0 0 16 0"/><path d="M6 14V8h12v6M9 8V5h6v3"/>',
      '<path d="m4 17 5-5 3 3 8-9"/><path d="M14 6h6v6"/>',
      '<path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="8"/>'
    ];
    document.querySelectorAll('.lux-service-icon').forEach((el, index) => {
      el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + iconPaths[index % iconPaths.length] + '</svg>';
      el.setAttribute('aria-hidden', 'true');
    });
    document.querySelectorAll('.float-wa').forEach((el) => {
      const label = el.querySelector('span');
      el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a8.4 8.4 0 0 1-12.4 7.4L4 20l1.2-3.4A8.4 8.4 0 1 1 20 11.5Z"/><path d="M9 8.5c.5 2.5 2 4 4.5 5l1.2-1.2 2 1c-.3 1.4-1.2 2-2.6 1.8-3.8-.7-6.6-3.5-7.3-7.3C6.6 6.4 7.2 5.5 8.6 5.2l1 2L9 8.5Z"/></svg>' + (label ? '<span>' + label.textContent + '</span>' : '');
    });
    document.querySelectorAll('.float-call').forEach((el) => {
      const label = el.querySelector('span');
      el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.5h3l1.4 4-2 1.5a15 15 0 0 0 6.1 6.1l1.5-2 4 1.4v3c0 1.1-.9 2-2 2A15.5 15.5 0 0 1 4.5 5.5c0-1.1.9-2 2-2Z"/></svg>' + (label ? '<span>' + label.textContent + '</span>' : '');
    });

    // Subtle reveal on scroll, with a reduced-motion fallback.
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches && 'IntersectionObserver' in window) {
      const revealObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -35px 0px' });
      document.querySelectorAll('main > section:not(.lux-hero), .lux-service-card, .lux-project-card, .lux-process-grid article, .lux-why-grid article').forEach((el) => {
        if (el.closest('.lux-hero')) return;
        el.classList.add('reveal-on-scroll');
        revealObserver.observe(el);
      });
    }

    // Accessible gallery lightbox.
    const galleryItems = document.querySelectorAll('.lux-gallery-item');
    if (galleryItems.length && !document.querySelector('.alrayan-lightbox')) {
      const dialog = document.createElement('dialog');
      dialog.className = 'alrayan-lightbox';
      dialog.innerHTML = '<button type="button" class="alrayan-lightbox-close" aria-label="إغلاق الصورة">×</button><figure><img alt=""><figcaption></figcaption></figure>';
      document.body.appendChild(dialog);
      const lightboxImage = dialog.querySelector('img');
      const lightboxCaption = dialog.querySelector('figcaption');
      const closeLightbox = () => dialog.close();
      dialog.querySelector('.alrayan-lightbox-close').addEventListener('click', closeLightbox);
      dialog.addEventListener('click', (event) => { if (event.target === dialog) closeLightbox(); });
      galleryItems.forEach((figure) => {
        const image = figure.querySelector('img');
        if (!image) return;
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'gallery-open';
        trigger.setAttribute('aria-label', 'عرض الصورة بحجم أكبر');
        trigger.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5M10.8 7.8v6M7.8 10.8h6"/></svg>';
        figure.appendChild(trigger);
        trigger.addEventListener('click', () => {
          lightboxImage.src = image.currentSrc || image.src;
          lightboxImage.alt = image.alt;
          lightboxCaption.textContent = figure.querySelector('figcaption')?.textContent || image.alt;
          dialog.showModal();
        });
      });
    }

    document.querySelectorAll('.nav-toggle').forEach((toggle) => {
      const header = toggle.closest('.header') || toggle.parentElement;
      const nav = header && header.querySelector('.nav');
      if (!nav) return;
      toggle.addEventListener('click', () => {
        const open = nav.classList.toggle('open');
        document.body.classList.toggle('menu-open', open);
        toggle.setAttribute('aria-expanded', String(open));
      });
      nav.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
        nav.classList.remove('open');
        document.body.classList.remove('menu-open');
        toggle.setAttribute('aria-expanded', 'false');
      }));
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && nav.classList.contains('open')) {
          nav.classList.remove('open');
          document.body.classList.remove('menu-open');
          toggle.setAttribute('aria-expanded', 'false');
          toggle.focus();
        }
      });
    });

    document.addEventListener('click', (event) => {
      const target = event.target.closest && event.target.closest('a, button');
      if (!target) return;
      if (target.matches('a[data-phone-link], a[href^="tel:"]')) track('phone_click', { link_url: target.href });
      if (target.matches('a[data-wa-link], a[href*="wa.me"]')) track('whatsapp_click', { link_url: target.href });
      if (target.matches('[data-cta]')) track('cta_click', { cta_name: target.dataset.cta || 'unspecified', link_url: target.tagName === 'A' ? target.href : undefined });
      if (target.matches('[data-service-inquiry]')) track('service_inquiry', { service: target.dataset.service || 'unspecified' });
    });

    const form = document.querySelector('.quote-form');
    if (!form) return;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const data = new FormData(form);
      const status = form.querySelector('.form-status');
      const rawWa = (CONFIG.whatsappNumber || '').replace(/[^0-9]/g, '');
      if (!rawWa || rawWa.includes('PLACEHOLDER')) {
        if (status) status.textContent = 'لم يُعتمد رقم واتساب الشركة بعد. يلزم إدخال الرقم الدولي الصحيح في ملف إعدادات الموقع قبل استقبال الطلبات.';
        return;
      }
      const details = {
        city: String(data.get('city') || getPageEmirate()),
        area: String(data.get('area') || ''),
        service: String(data.get('service') || ''),
        form_id: form.id || 'quote-form'
      };
      track('form_submit', details);
      track('generate_lead', details);
      const message = [
        'طلب تقييم لخدمة مسبح من موقع الريان',
        'الاسم: ' + (data.get('name') || ''),
        'الهاتف: ' + (data.get('phone') || ''),
        'الإمارة: ' + details.city,
        'المنطقة: ' + (details.area || 'غير محددة'),
        'الخدمة: ' + details.service,
        'التفاصيل: ' + (data.get('details') || 'غير محدد')
      ].join('\n');
      const url = 'https://wa.me/' + rawWa + '?text=' + encodeURIComponent(message);
      const opened = window.open(url, '_blank', 'noopener,noreferrer');
      if (!opened) window.location.href = url;
      if (status) status.textContent = 'جهزنا رسالة طلبك. راجع البيانات في واتساب، ثم أرسلها إلى فريق الريان لإتمام الاستفسار.';
    });
  });
})();