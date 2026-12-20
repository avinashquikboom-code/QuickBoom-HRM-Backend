const swaggerJsdoc = require('swagger-jsdoc');
const env = require('./environment');

const options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'HOPKID Centralized Backend API',
      version: '1.0.0',
      description:
        'Single centralized Node.js + Express + Prisma + PostgreSQL API serving Hopkid Ecommerce Web, Flutter Customer App, Admin Panel, POS, Delivery Agent App, HRM, and future CRM.',
    },
    servers: [
      {
        url: `http://localhost:${env.port}${env.apiPrefix}`,
        description: 'Local Development Server',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    security: [{ bearerAuth: [] }],
  },
  apis: ['./src/ecom/modules/**/routes/*.routes.js', './src/ecom/routes/index.js'],
};

const swaggerSpec = swaggerJsdoc(options);

module.exports = swaggerSpec;
