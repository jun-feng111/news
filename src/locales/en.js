export default {
  app: {
    title: 'Presales Intel Hub',
  },
  nav: {
    home: 'Home',
    all: 'All',
    category: 'Category',
    settings: 'Settings',
  },
  home: {
    title: 'Today Top 10',
  },
  articles: {
    title: 'All Articles',
    search: 'Search...',
    sort_score: 'By Score',
    sort_date: 'By Date',
    empty: 'No matching articles',
  },
  category: {
    suffix: 'Category',
    empty: 'No articles in this category',
  },
  detail: {
    back: 'Back',
    ai_summary: 'AI Summary',
    read_original: 'Read Original',
    favorite: 'Favorite',
    favorited: 'Favorited',
    source: 'Source',
    score: 'Score',
  },
  settings: {
    title: 'Settings',
    rss_management: 'RSS Feed Management',
    rss_desc: 'RSS feeds are configured in src/data/feeds.json. Commit changes to take effect.',
    col_name: 'Name',
    col_category: 'Category',
    col_url: 'RSS URL',
    data_update: 'Data Update',
    update_desc: 'GitHub Actions refreshes industry news hourly and generates a policy digest daily at 00:30 UTC (08:30 Beijing time).\nOr trigger manually in the Actions tab.',
    favorites_stat: 'Favorites',
    favorited_count: 'Favorited: {count} articles',
  },
  common: {
    no_data: 'No data yet. Please run the collection script first.',
    loading: 'Loading...',
  },
}