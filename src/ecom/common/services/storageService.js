const fs = require('fs');
const path = require('path');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { v4: uuidv4 } = require('uuid');
const env = require('../config/environment');

const isS3Configured = Boolean(env.aws.accessKeyId && env.aws.secretAccessKey && env.aws.bucket);

const s3Client = isS3Configured
  ? new S3Client({
      region: env.aws.region,
      credentials: {
        accessKeyId: env.aws.accessKeyId,
        secretAccessKey: env.aws.secretAccessKey,
      },
    })
  : null;

const uploadFile = async (file, folder = 'general') => {
  if (!file) return null;

  const ext = path.extname(file.originalname || '') || '.bin';
  const key = `${folder}/${uuidv4()}${ext}`;

  if (s3Client) {
    await s3Client.send(
      new PutObjectCommand({
        Bucket: env.aws.bucket,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
      })
    );

    const baseUrl = env.aws.publicUrl || `https://${env.aws.bucket}.s3.${env.aws.region}.amazonaws.com`;
    return {
      key,
      url: `${baseUrl}/${key}`,
      storage: 's3',
    };
  }

  const uploadDir = path.join(process.cwd(), 'uploads', folder);
  fs.mkdirSync(uploadDir, { recursive: true });
  const fileName = path.basename(key);
  const fullPath = path.join(uploadDir, fileName);
  fs.writeFileSync(fullPath, file.buffer);

  return {
    key,
    url: `/uploads/${folder}/${fileName}`,
    storage: 'local',
  };
};

module.exports = {
  uploadFile,
  isS3Configured,
};
