(() => {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/service-worker.js').catch((error) => {
        console.error('PWA service worker registration failed:', error);
      });
    });
  }

  const installButton = document.getElementById('pwaInstallButton');
  const iosInstructions = document.getElementById('iosInstallInstructions');
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
    navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

  if (iosInstructions) {
    iosInstructions.hidden = !isIOS || isStandalone;
  }

  if (!installButton) return;

  let deferredInstallPrompt = null;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    installButton.hidden = false;
  });

  installButton.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;

    const installPrompt = deferredInstallPrompt;
    deferredInstallPrompt = null;
    installButton.hidden = true;

    try {
      await installPrompt.prompt();
    } catch (error) {
      console.error('PWA install prompt failed:', error);
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    installButton.hidden = true;
  });
})();
