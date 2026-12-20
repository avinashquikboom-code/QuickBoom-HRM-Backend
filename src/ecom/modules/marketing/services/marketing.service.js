const repo = require('../repositories/marketing.repository');
const { uploadFile } = require('../../../common/services/storageService');

const getBanners = (query) => repo.listActiveBanners({ placement: query?.placement, take: 20 });
const getCampaigns = () => repo.listActiveCampaigns();
const createCampaign = (data) => repo.createCampaign(data);
const createBanner = (data) => repo.createBanner(data);
const uploadMedia = (file) => uploadFile(file, 'marketing');

module.exports = { getBanners, getCampaigns, createCampaign, createBanner, uploadMedia };
