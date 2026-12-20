const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const upload = require('../../../common/middleware/upload.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/marketing.controller');
const validators = require('../validators/marketing.validator');

const router = express.Router();

router.get('/banners', controller.listBanners);
router.get('/campaigns', controller.listCampaigns);
router.post('/upload', authenticate, requireRoles(ROLES.ADMIN), upload.single('file'), controller.upload);
router.post('/campaigns', authenticate, requireRoles(ROLES.ADMIN), validate(validators.campaignSchema), controller.createCampaign);
router.post('/banners', authenticate, requireRoles(ROLES.ADMIN), validate(validators.bannerSchema), controller.createBanner);

module.exports = router;
