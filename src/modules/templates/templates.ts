import asyncWorker from './designs/async-worker'
import haWeb from './designs/ha-web'
import serverlessApi from './designs/serverless-api'
import singleEc2 from './designs/single-ec2'
import staticSite from './designs/static-site'
import type { Template } from './types'

/**
 * The starter templates (PRD-006), ordered as a learning path: each one is the natural next step
 * of the one before it (`nextTemplateId`).
 */
const templates: Template[] = [singleEc2, haWeb, serverlessApi, staticSite, asyncWorker]

export default templates
