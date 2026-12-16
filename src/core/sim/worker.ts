/// <reference lib="webworker" />
import * as Comlink from 'comlink'
import { discoverNetworkFacts, discoverSimModels } from './discover'
import { simApi } from './run'

// A worker is its own JavaScript realm: register the models and the network facts here.
discoverNetworkFacts()
discoverSimModels()

Comlink.expose(simApi)
