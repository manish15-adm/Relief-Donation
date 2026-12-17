// Every screen has its own address, so the Back button works and a page can be bookmarked or shared.
// On the server the address is a path (/donate). In the Claude preview it is the part after # (#donate).
import { useEffect, useState } from 'react';
import { PREVIEW } from './api';

export function currentRoute(): string {
  const raw = PREVIEW ? window.location.hash.replace(/^#/, '') : window.location.pathname.replace(/^\/+|\/+$/g, '');
  return /^[a-z0-9-]*$/.test(raw) ? raw : '';
}

export function go(name: string, replace = false) {
  if (name !== currentRoute()) {
    if (PREVIEW) {
      if (replace) window.history.replaceState(null, '', `#${name}`); else window.location.hash = name;
    } else if (replace) {
      window.history.replaceState(null, '', `/${name}`);
    } else {
      window.history.pushState(null, '', `/${name}`);
    }
  }
  window.dispatchEvent(new Event('uc61-route'));
  window.scrollTo({ top: 0 });
}

export function useRoute(): string {
  const [route, setRoute] = useState(currentRoute());
  useEffect(() => {
    const update = () => setRoute(currentRoute());
    window.addEventListener('popstate', update);
    window.addEventListener('hashchange', update);
    window.addEventListener('uc61-route', update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener('hashchange', update);
      window.removeEventListener('uc61-route', update);
    };
  }, []);
  return route;
}

export function Link({ to, className, children, onClick, current }: {
  to: string; className?: string; children: React.ReactNode; onClick?: () => void; current?: boolean;
}) {
  return (
    <a href={PREVIEW ? `#${to}` : `/${to}`} className={className} aria-current={current ? 'page' : undefined}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        onClick?.();
        go(to);
      }}>{children}</a>
  );
}
