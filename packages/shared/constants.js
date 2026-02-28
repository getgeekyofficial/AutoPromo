const TIERS = {
  starter: {
    name: 'Starter',
    price: 97,
    limits: {
      social_posts: 30,
      blogs: 0,
      emails: 0,
      ads: 0,
      videos: 0,
      pr: 0,
    },
    features: ['social_media', 'self_serve_portal'],
    managed: false,
  },
  growth: {
    name: 'Growth',
    price: 497,
    limits: {
      social_posts: 60,
      blogs: 4,
      emails: 4,
      ads: 0,
      videos: 0,
      pr: 0,
    },
    features: ['social_media', 'blogs', 'email_marketing', 'monthly_strategy_call', 'managed'],
    managed: true,
  },
  scale: {
    name: 'Scale',
    price: 1497,
    limits: {
      social_posts: 90,
      blogs: 8,
      emails: 8,
      ads: 10,
      videos: 4,
      pr: 2,
    },
    features: ['social_media', 'blogs', 'email_marketing', 'video_shorts', 'ad_copy', 'pr_pitching', 'managed'],
    managed: true,
  },
  enterprise: {
    name: 'Enterprise',
    price: null, // custom pricing
    limits: {
      social_posts: 150,
      blogs: 12,
      emails: 12,
      ads: 20,
      videos: 8,
      pr: 4,
    },
    features: ['social_media', 'blogs', 'email_marketing', 'video_shorts', 'ad_copy', 'pr_pitching', 'white_label', 'multi_brand', 'dedicated_notion', 'managed'],
    managed: true,
  },
};

const CONTENT_TYPE_MAP = {
  post: 'social_posts',
  blog: 'blogs',
  email: 'emails',
  ad: 'ads',
  video: 'videos',
  pr: 'pr',
  script: 'videos',
};

const PLATFORM_DEFAULTS = {
  instagram: {
    optimal_times: ['11:00', '14:00', '19:00'],
    hashtag_limit: 30,
    max_chars: 2200,
    content_types: ['post', 'video'],
  },
  linkedin: {
    optimal_times: ['08:00', '10:00', '17:00'],
    hashtag_limit: 5,
    max_chars: 3000,
    content_types: ['post', 'blog'],
  },
  tiktok: {
    optimal_times: ['12:00', '19:00', '21:00'],
    hashtag_limit: 5,
    max_chars: 2200,
    content_types: ['video'],
  },
  youtube: {
    optimal_times: ['14:00', '17:00'],
    hashtag_limit: 15,
    max_chars: 5000,
    content_types: ['video'],
  },
  facebook: {
    optimal_times: ['09:00', '13:00', '16:00'],
    hashtag_limit: 10,
    max_chars: 63206,
    content_types: ['post', 'video', 'ad'],
  },
  twitter: {
    optimal_times: ['09:00', '12:00', '17:00'],
    hashtag_limit: 3,
    max_chars: 280,
    content_types: ['post'],
  },
  wordpress: {
    optimal_times: ['10:00'],
    hashtag_limit: 0,
    max_chars: null,
    content_types: ['blog'],
  },
};

const QUALITY_THRESHOLDS = {
  AUTO_APPROVE: 8,
  ESCALATE_MIN: 6,
  REGENERATE_BELOW: 6,
  MAX_REGEN_ATTEMPTS: 3,
};

const APPROVAL_TIMEOUT_HOURS = 48;

const OUTREACH_SEQUENCE = [
  { day: 0, template: 'outreach_email_cold' },
  { day: 3, template: 'outreach_email_value' },
  { day: 7, template: 'outreach_email_social_proof' },
  { day: 12, template: 'outreach_email_urgency' },
  { day: 18, template: 'outreach_email_breakup' },
];

const API_COST_ESTIMATES = {
  claude_input_per_1k: 0.015,
  claude_output_per_1k: 0.075,
  elevenlabs_per_char: 0.00003,
  replicate_per_image: 0.004,
  buffer_monthly: 0,
};

const RETRY_CONFIG = {
  maxAttempts: 3,
  delays: [1000, 3000, 9000],
};

module.exports = {
  TIERS,
  CONTENT_TYPE_MAP,
  PLATFORM_DEFAULTS,
  QUALITY_THRESHOLDS,
  APPROVAL_TIMEOUT_HOURS,
  OUTREACH_SEQUENCE,
  API_COST_ESTIMATES,
  RETRY_CONFIG,
};
