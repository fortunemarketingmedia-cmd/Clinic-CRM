export function isPublicAppRoute(pathname: string) {
  return pathname === '/login'
    || (process.env.NODE_ENV === 'development' && pathname === '/design-system')
    || pathname === '/qr'
    || pathname.startsWith('/qr/')
    || pathname === '/consent'
    || pathname.startsWith('/consent/');
}
