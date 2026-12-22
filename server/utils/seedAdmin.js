const User = require('../models/User');
const { ALL_VIEWS } = require('../models/User');

async function seedDefaultAdmin() {
  const adminUsername = (process.env.ADMIN_USERNAME || 'dineshadmin').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'StrongPass123';

  let admin = await User.findOne({ username: adminUsername });
  if (!admin) {
    admin = new User({
      username: adminUsername,
      displayName: 'Dinesh Admin',
      email: 'admin@aura.local',
      role: 'admin',
      isActive: true,
      permissions: {
        canUseMcp: true,
        canUseAi: true,
        canUseVideo: true,
        canUseDiscover: true,
        canUploadMedia: true,
        canManageUsers: true,
      },
      allowedViews: [...ALL_VIEWS],
      quotas: {
        maxTracks: 9999,
        maxVideos: 999,
      },
    });
    admin.setPassword(adminPassword);
    await admin.save();
    console.log(`[Auth] Seeded default admin user: "${adminUsername}"`);
  } else if (admin.role !== 'admin' || !admin.permissions?.canUseMcp) {
    admin.role = 'admin';
    admin.isActive = true;
    admin.permissions = {
      canUseMcp: true,
      canUseAi: true,
      canUseVideo: true,
      canUseDiscover: true,
      canUploadMedia: true,
      canManageUsers: true,
    };
    await admin.save();
  }
}

module.exports = { seedDefaultAdmin };
