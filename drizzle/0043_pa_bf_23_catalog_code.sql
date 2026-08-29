UPDATE `inventory_catalog`
SET `code` = 'PA-BF-23',
	`updated_at` = CURRENT_TIMESTAMP
WHERE `code` = 'ITM-E72434FC'
	AND `barcode` = 'PA-BF-23'
	AND NOT EXISTS (
		SELECT 1
		FROM `inventory_catalog` AS `official`
		WHERE `official`.`code` = 'PA-BF-23'
	);
