if (import.meta.env.MODE !== 'standalone' && new URLSearchParams(location.search).has('tools')) {
  import('./Tools.jsx')
} else {
  import('./Dashboard.jsx')
}
