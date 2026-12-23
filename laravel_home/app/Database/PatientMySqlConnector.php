<?php

namespace App\Database;

use Illuminate\Database\Connectors\MySqlConnector;
use Throwable;

/**
 * The shared host refuses new database connections for a moment when several visitors arrive together.
 * Waits briefly and tries again (at most 0.75 s in total) instead of showing an error page.
 */
class PatientMySqlConnector extends MySqlConnector
{
    private const BUSY = '/\[(?:2002|1040|1203|1226)\]/';

    public function createConnection($dsn, array $config, array $options)
    {
        foreach ([100, 250, 400] as $waitMs) {
            try {
                return parent::createConnection($dsn, $config, $options);
            } catch (Throwable $e) {
                if (! preg_match(self::BUSY, $e->getMessage())) {
                    throw $e;
                }
                usleep(($waitMs + random_int(-40, 40)) * 1000);
            }
        }

        return parent::createConnection($dsn, $config, $options);
    }
}
